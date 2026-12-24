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
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';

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
const TEST_PASSWORD = 'Rollamo#Module8!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m8-pg-'));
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
    files.some((f) => f === '0024_phase8_manufacturing_routing.sql'),
    'Migration 0024_phase8_manufacturing_routing.sql must exist',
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

describe('Module 8 Manufacturing Routing Plans Runtime & Production/QC Integration', () => {
  it('enforces routing master, multi-revision lifecycle, operation sequencing, machine/skill separation, immutability, Module 18 QC gate lock, and Dashboard/Reports integration', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl, baseTempDir } = ctx;

    // 1. Seed Organization & Users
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

    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [superAdminUser] = await db
      .insert(schema.users)
      .values({ email: 'super.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [prodMgr1] = await db
      .insert(schema.users)
      .values({ email: 'prodmgr1.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [prodMgr2] = await db
      .insert(schema.users)
      .values({ email: 'prodmgr2.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [qcHead] = await db
      .insert(schema.users)
      .values({ email: 'qc.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [operatorUser] = await db
      .insert(schema.users)
      .values({ email: 'operator.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [employeeOnlyUser] = await db
      .insert(schema.users)
      .values({ email: 'employee.m8@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();

    const allRoles = await db.select().from(schema.roles);
    const roleIdByCode = new Map(allRoles.map((r) => [r.code, r.id]));
    await db.insert(schema.userRoles).values([
      { userId: superAdminUser.id, roleId: roleIdByCode.get('SUPER_ADMIN')! },
      { userId: prodMgr1.id, roleId: roleIdByCode.get('PRODUCTION_MANAGER')! },
      { userId: prodMgr2.id, roleId: roleIdByCode.get('PRODUCTION_MANAGER')! },
      { userId: qcHead.id, roleId: roleIdByCode.get('QUALITY_HEAD')! },
      { userId: operatorUser.id, roleId: roleIdByCode.get('OPERATOR')! },
      { userId: employeeOnlyUser.id, roleId: roleIdByCode.get('EMPLOYEE')! },
    ]);

    const superSession = await loginSession(baseUrl, 'super.m8@rollamo.test', TEST_PASSWORD);
    const pm1Session = await loginSession(baseUrl, 'prodmgr1.m8@rollamo.test', TEST_PASSWORD);
    const pm2Session = await loginSession(baseUrl, 'prodmgr2.m8@rollamo.test', TEST_PASSWORD);
    const qcSession = await loginSession(baseUrl, 'qc.m8@rollamo.test', TEST_PASSWORD);
    const opSession = await loginSession(baseUrl, 'operator.m8@rollamo.test', TEST_PASSWORD);
    const empSession = await loginSession(baseUrl, 'employee.m8@rollamo.test', TEST_PASSWORD);

    // 2. Seed Raw Material, Parts, BOMs (Active + Draft)
    const [rawMat] = await db
      .insert(schema.rawMaterials)
      .values({
        materialGrade: 'EN24 Alloy Steel',
        materialNumber: 'RM-EN24',
        isActive: true,
        createdBy: prodMgr1.id,
      })
      .returning();
    const [rawSize] = await db
      .insert(schema.rawMaterialSizes)
      .values({
        rawMaterialId: rawMat.id,
        sizeLabel: 'DIA 50MM',
        normalizedSize: 'DIA50MM',
        isActive: true,
        createdBy: prodMgr1.id,
      })
      .returning();

    const [partMain] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'ROL-FLANGE-50',
        partDescription: 'Precision Turned Flange 50mm',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        rawMaterialId: rawMat.id,
        rawMaterialSizeId: rawSize.id,
        weightPerPieceKg: '1.2500',
        isActive: true,
        createdBy: prodMgr1.id,
      })
      .returning();

    const [partSecond] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'ROL-COLLAR-25',
        partDescription: 'Milled Spacer Collar 25mm',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        rawMaterialId: rawMat.id,
        rawMaterialSizeId: rawSize.id,
        weightPerPieceKg: '0.4500',
        isActive: true,
        createdBy: prodMgr1.id,
      })
      .returning();

    const { bomHeader, bomRevActive } = await db.transaction(async (tx) => {
      const [hdr] = await tx
        .insert(schema.bomHeaders)
        .values({
          bomNumber: 'BOM-FLANGE-50',
          parentPartId: partMain.id,
          description: 'Flange Bill of Materials',
          isActive: true,
          createdBy: prodMgr1.id,
        })
        .returning();
      const [rev] = await tx
        .insert(schema.bomRevisions)
        .values({
          bomId: hdr.id,
          revisionNumber: 1,
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          activatedBy: prodMgr1.id,
          activatedAt: new Date(),
          createdBy: prodMgr1.id,
        })
        .returning();
      await tx
        .update(schema.bomHeaders)
        .set({ activeRevisionId: rev.id })
        .where(eq(schema.bomHeaders.id, hdr.id));
      return { bomHeader: hdr, bomRevActive: rev };
    });

    // 3. Lookup Machine Categories & Seed Machines (OK Turning, Milling, Breakdown/Held, Retired)
    const [catTurning] = await db
      .select()
      .from(schema.machineCategories)
      .where(eq(schema.machineCategories.code, 'CNC_TURNING'))
      .limit(1);
    const [catMilling] = await db
      .select()
      .from(schema.machineCategories)
      .where(eq(schema.machineCategories.code, 'CNC_MILLING'))
      .limit(1);
    assert.ok(catTurning && catMilling);

    const [turnMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-T-M8-01',
        machineName: 'Turn Lathe 01',
        categoryId: catTurning.id,
        status: 'IDLE',
        isActive: true,
      })
      .returning();
    const [millMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-M-M8-01',
        machineName: 'VMC Milling 01',
        categoryId: catMilling.id,
        status: 'IDLE',
        isActive: true,
      })
      .returning();
    const [heldMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-T-M8-HELD',
        machineName: 'Lathe Under Breakdown Hold',
        categoryId: catTurning.id,
        status: 'BREAKDOWN',
        isActive: true,
      })
      .returning();
    await db.insert(schema.machineMaintenanceOrders).values({
      ticketNumber: 'MNT-2026-8801',
      machineId: heldMachine.id,
      maintenanceType: 'CORRECTIVE',
      severity: 'HIGH',
      status: 'REPORTED',
      title: 'Spindle bearing seizure',
      reportedByUserId: prodMgr1.id,
      blockingHoldActive: true,
    });
    const [retiredMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-T-M8-RET',
        machineName: 'Retired Lathe',
        categoryId: catTurning.id,
        status: 'RETIRED',
        isActive: false,
        deactivatedAt: new Date(),
        deactivatedBy: prodMgr1.id,
        deactivationReason: 'Decommissioned before test',
      })
      .returning();

    // 4. Seed Module 21 Skills & Scales (Default scale + Secondary scale to test scale mismatch)
    const [skillCat] = await db
      .insert(schema.skillCategories)
      .values({
        categoryCode: 'MACHINING',
        categoryName: 'CNC Machining',
        displayOrder: 1,
        isActive: true,
      })
      .returning();
    const [scaleMain] = await db
      .insert(schema.skillProficiencyScales)
      .values({
        scaleCode: 'LEVEL_1_4',
        scaleName: 'Shop Floor 1-4',
        isDefault: true,
        isActive: true,
      })
      .returning();
    const [scaleOther] = await db
      .insert(schema.skillProficiencyScales)
      .values({
        scaleCode: 'AUDIT_A_C',
        scaleName: 'Audit Grade Scale',
        isDefault: false,
        isActive: true,
      })
      .returning();
    const [lvlMain] = await db
      .insert(schema.skillProficiencyLevels)
      .values({
        scaleId: scaleMain.id,
        levelRank: 2,
        levelCode: 'L2',
        levelName: 'Independent Operator',
        isActive: true,
      })
      .returning();
    const [lvlOther] = await db
      .insert(schema.skillProficiencyLevels)
      .values({
        scaleId: scaleOther.id,
        levelRank: 1,
        levelCode: 'A1',
        levelName: 'Grade A',
        isActive: true,
      })
      .returning();
    const [turnSkill] = await db
      .insert(schema.skillDefinitions)
      .values({
        skillCode: 'SK-TURN',
        skillName: 'CNC Turning Setup & Operation',
        categoryId: skillCat.id,
        proficiencyScaleId: scaleMain.id,
        isActive: true,
      })
      .returning();

    // 5. Seed Calibrated Measurement Equipment, Inspection Plan & Quality Gates
    const validEqRes = await apiJson(baseUrl, qcSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'VER-M8-01',
      equipmentName: 'Digital Vernier Mitutoyo',
      category: 'MICROMETER',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2029-12-31',
    });
    assert.equal(validEqRes.status, 201);
    const validEq = validEqRes.json.data;

    const planRes = await apiJson(baseUrl, qcSession, 'POST', '/api/v1/quality/plans', {
      planCode: 'FLANGE-OD-50',
      title: 'Flange OD 50.00 +/- 0.05 Check',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Outer Diameter',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 50.0,
          lowerLimit: 49.95,
          upperLimit: 50.05,
          uom: 'mm',
          requiredSampleCount: 1,
        },
      ],
    });
    assert.equal(planRes.status, 201);
    const planV1 = planRes.json.data;

    const gateRes = await apiJson(baseUrl, qcSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-M8-TURN',
      gateName: 'Turning Phase Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: planV1.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: true,
      requiresCocOnPass: false,
    });
    assert.equal(gateRes.status, 201);
    const gateTurn = gateRes.json.data;

    // 6. Store a Controlled Local Document & verify lookups
    const uploadStorage = new LocalStorageProvider({
      storageRoot: path.join(baseTempDir, 'uploads'),
      nodeEnv: 'test',
      skipRootPolicyValidation: true,
    });
    await uploadStorage.ensureReady();
    const docPayload = Buffer.from('ROLLAMO-CONTROLLED-WI-OP10-REV1');
    const storageKey = uploadStorage.generateStorageKey();
    const sha256Checksum = crypto.createHash('sha256').update(docPayload).digest('hex');
    const tmpHandle = await uploadStorage.createTempFile();
    await fs.writeFile(tmpHandle.tempPath, docPayload);
    await uploadStorage.commitTempFile(tmpHandle.tempPath, storageKey);
    const [storedDoc] = await db
      .insert(schema.documents)
      .values({
        originalFilename: 'WI-OP10-Flange-Turn.txt',
        storageProvider: 'local',
        storageKey,
        mimeType: 'text/plain',
        fileSizeBytes: docPayload.length,
        sha256Checksum,
        uploadedBy: prodMgr1.id,
        isActive: true,
      })
      .returning();

    const lookupsRes = await apiJson(baseUrl, pm1Session, 'GET', '/api/v1/routings/lookups');
    assert.equal(lookupsRes.status, 200);
    assert.ok(lookupsRes.json.data.parts.length >= 2);
    assert.ok(lookupsRes.json.data.machines.length >= 2);
    assert.ok(lookupsRes.json.data.skills.length >= 1);

    // 7. RBAC Denial checks
    const empDenied = await apiJson(baseUrl, empSession, 'GET', '/api/v1/routings');
    assert.equal(empDenied.status, 403, 'Baseline EMPLOYEE must not read routings');

    const opCreateDenied = await apiJson(baseUrl, opSession, 'POST', '/api/v1/routings', {
      routingName: 'Unauthorized Op Routing',
      partId: partMain.id,
    });
    assert.equal(opCreateDenied.status, 403, 'OPERATOR cannot create routings');

    // 8. Validation rejections on operation creation
    // 8a. Machine category mismatch (putting Milling machine under Turning category)
    const mismatchCatCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Invalid Category Routing',
      partId: partMain.id,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10',
          operationName: 'Bad Machine Category',
          machineCategoryId: catTurning.id,
          eligibleMachines: [{ machineId: millMachine.id }],
        },
      ],
    });
    assert.equal(mismatchCatCreate.status, 400);

    // 8b. Retired / inactive machine rejected
    const retiredMacCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Retired Machine Routing',
      partId: partMain.id,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10',
          operationName: 'Retired Machine Op',
          machineCategoryId: catTurning.id,
          eligibleMachines: [{ machineId: retiredMachine.id }],
        },
      ],
    });
    assert.equal(retiredMacCreate.status, 409);

    // 8c. Skill proficiency scale mismatch rejected (skill uses scaleMain, level is from scaleOther)
    const badScaleCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Bad Scale Routing',
      partId: partMain.id,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10',
          operationName: 'Wrong Skill Scale Op',
          machineCategoryId: catTurning.id,
          requiredSkills: [{ skillId: turnSkill.id, minimumLevelId: lvlOther.id }],
        },
      ],
    });
    assert.equal(badScaleCreate.status, 400);

    // 9. Create Primary Routing (auto-numbered RTG-YYYY-000001) + Alternative Routing for same Part
    const createMainRes = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Flange 50mm Standard Process',
      partId: partMain.id,
      bomId: bomHeader.id,
      bomRevisionId: bomRevActive.id,
      isDefaultForPart: true,
      effectiveFrom: '2026-01-01',
      manufacturingInstructions: 'Inspect bar stock diameter before CNC roughing.',
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10-TURN',
          operationName: 'CNC Turning Rough & Finish',
          machineCategoryId: catTurning.id,
          setupTime: 25,
          cycleTime: 4.5,
          timeUnit: 'MINUTES',
          expectedOutputBasis: 'PER_PIECE',
          expectedOutputQty: 1,
          isQcRequired: true,
          checkpointType: 'IN_PROCESS_PHASE',
          qualityGateId: gateTurn.id,
          inspectionPlanId: planV1.id,
          eligibleMachines: [{ machineId: turnMachine.id, isPreferred: true }],
          requiredSkills: [{ skillId: turnSkill.id, minimumLevelId: lvlMain.id, isMandatory: true }],
        },
        {
          operationSequence: 20,
          operationCode: 'OP20-MILL',
          operationName: 'CNC Slot Milling & Deburr',
          machineCategoryId: catMilling.id,
          setupTime: 15,
          cycleTime: 3.0,
          timeUnit: 'MINUTES',
          expectedOutputBasis: 'PER_PIECE',
          expectedOutputQty: 1,
          dependsOnOperationSequence: 10,
          isQcRequired: true,
          checkpointType: 'FINAL_CMM',
          qualityGateId: gateTurn.id,
          inspectionPlanId: planV1.id,
          eligibleMachines: [{ machineId: millMachine.id, isPreferred: true }],
        },
      ],
    });
    assert.equal(createMainRes.status, 201, JSON.stringify(createMainRes.json));
    const mainRouting = createMainRes.json.data.routing;
    const rev1 = createMainRes.json.data.selectedRevision;
    assert.match(mainRouting.routingCode, /^RTG-\d{4}-\d{6}$/);
    assert.equal(mainRouting.isDefaultForPart, true);
    assert.equal(rev1.revisionNumber, 1);
    assert.equal(rev1.status, 'DRAFT');
    assert.equal(createMainRes.json.data.operations.length, 2);
    // Verify skill requirement NEVER populates machine eligibility automatically
    assert.equal(createMainRes.json.data.operations[0].eligibleMachines.length, 1);
    assert.equal(createMainRes.json.data.operations[0].requiredSkills.length, 1);

    // Attempt to create Alternative Routing as default while primary is still default -> 409 Conflict
    const altDefaultConflict = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingCode: 'RTG-FLANGE-ALT-CONFLICT',
      routingName: 'Flange Alternative Multi-Axis',
      partId: partMain.id,
      isDefaultForPart: true,
    });
    assert.equal(altDefaultConflict.status, 409);

    // Create Alternative Routing for same Part (non-default) -> 201 Created
    const createAltRes = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingCode: 'RTG-FLANGE-ALT',
      routingName: 'Flange Alternative Multi-Axis',
      partId: partMain.id,
      isDefaultForPart: false,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10-MULTI',
          operationName: 'Turning & Milling Combined',
          machineCategoryId: catTurning.id,
          isQcRequired: true,
          checkpointType: 'FINAL_CMM',
        },
      ],
    });
    assert.equal(createAltRes.status, 201);
    const altRouting = createAltRes.json.data.routing;

    // Explicit switch: unset default on mainRouting -> set alt as default -> restore mainRouting as default
    assert.equal(
      (await apiJson(baseUrl, pm1Session, 'PATCH', `/api/v1/routings/${mainRouting.id}`, { isDefaultForPart: false })).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, pm1Session, 'PATCH', `/api/v1/routings/${altRouting.id}`, { isDefaultForPart: true })).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, pm1Session, 'PATCH', `/api/v1/routings/${altRouting.id}`, { isDefaultForPart: false })).status,
      200,
    );
    const setDefaultBack = await apiJson(baseUrl, pm1Session, 'PATCH', `/api/v1/routings/${mainRouting.id}`, {
      isDefaultForPart: true,
    });
    assert.equal(setDefaultBack.status, 200);
    assert.equal(setDefaultBack.json.data.isDefaultForPart, true);

    // 10. Attach Controlled Document & Verify Operator Download vs RBAC
    const op10Id = createMainRes.json.data.operations[0].id;
    const attachRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/documents`,
      {
        routingOperationId: op10Id,
        documentId: storedDoc.id,
        documentRole: 'WORK_INSTRUCTION',
        notes: 'Standard Setup Sheet',
      },
    );
    assert.equal(attachRes.status, 201);
    const docLinkId = attachRes.json.data.id;

    // Operator HAS routing.documents.read -> allowed to download
    const opDlRes = await fetch(
      `${baseUrl}/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/documents/${docLinkId}/download`,
      { headers: authHeaders(opSession) },
    );
    assert.equal(opDlRes.status, 200);
    assert.equal(await opDlRes.text(), 'ROLLAMO-CONTROLLED-WI-OP10-REV1');

    // Employee lacks routing.documents.read -> 403
    const empDlRes = await fetch(
      `${baseUrl}/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/documents/${docLinkId}/download`,
      { headers: authHeaders(empSession) },
    );
    assert.equal(empDlRes.status, 403);

    // 11. Reorder Draft Operations without unique sequence collision & Add/Delete Op 30
    const addOp30 = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/operations`,
      {
        operationSequence: 30,
        operationCode: 'OP30-TEMP',
        operationName: 'Temporary Wash',
        machineCategoryId: catTurning.id,
        dependsOnOperationSequence: 20,
      },
    );
    assert.equal(addOp30.status, 201);
    const delOp30 = await apiJson(
      baseUrl,
      pm1Session,
      'DELETE',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/operations/${addOp30.json.data.id}`,
    );
    assert.equal(delOp30.status, 200);

    const op20Id = createMainRes.json.data.operations[1].id;
    // Swap 10 and 20 temporarily then swap back (verifying 2-phase sequence reorder avoids unique constraint conflict)
    const swapRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/operations/reorder`,
      {
        items: [
          { operationId: op20Id, operationSequence: 10, dependsOnOperationSequence: null },
          { operationId: op10Id, operationSequence: 20, dependsOnOperationSequence: 10 },
        ],
      },
    );
    assert.equal(swapRes.status, 200);
    const swapBackRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/operations/reorder`,
      {
        items: [
          { operationId: op10Id, operationSequence: 10, dependsOnOperationSequence: null },
          { operationId: op20Id, operationSequence: 20, dependsOnOperationSequence: 10 },
        ],
      },
    );
    assert.equal(swapBackRes.status, 200);

    // 12. Revision Lifecycle: Submit -> Non-SuperAdmin Submitter Self-Approve Blocked (403) -> Separate Approver Approves & Activates
    const submitRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/submit`,
      {},
    );
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.json.data.status, 'PENDING_APPROVAL');

    // Editing operations after leaving DRAFT -> 409
    const editSubmittedOp = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/operations`,
      {
        operationSequence: 30,
        operationCode: 'OP30-NOPE',
        operationName: 'Not Allowed',
      },
    );
    assert.equal(editSubmittedOp.status, 409);

    const selfApproveDenied = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/approve`,
      { activateImmediately: true },
    );
    assert.equal(selfApproveDenied.status, 403, 'Submitter PM1 cannot self-approve');

    const approveRev1Res = await apiJson(
      baseUrl,
      pm2Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev1.id}/approve`,
      { activateImmediately: true, notes: 'Approved for release' },
    );
    assert.equal(approveRev1Res.status, 200);
    assert.equal(approveRev1Res.json.data.status, 'ACTIVE');

    // DB Trigger Immutability: direct SQL UPDATE on ACTIVE revision operations & non-status columns blocked
    await assert.rejects(
      db
        .update(schema.routingOperations)
        .set({ cycleTime: '99.000' })
        .where(eq(schema.routingOperations.id, op10Id)),
      (err: unknown) => {
        const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message ?? (err as { message?: string })?.message ?? '');
        return /not DRAFT|immutable/i.test(msg);
      },
    );

    // 13. Create Revision 2 (copied from Rev 1), add Op 30, compare Rev 1 vs Rev 2 (keep Rev 2 DRAFT while instantiating WO from Rev 1!)
    const rev2CreateRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions`,
      {
        copyFromRevisionId: rev1.id,
        effectiveFrom: '2026-01-01',
        changeSummary: 'Add ultrasonic wash & increase Op 10 cycle time',
      },
    );
    assert.equal(rev2CreateRes.status, 201);
    const rev2 = rev2CreateRes.json.data;
    assert.equal(rev2.revisionNumber, 2);
    assert.equal(rev2.status, 'DRAFT');
    const rev2DetailRes = await apiJson(
      baseUrl,
      pm1Session,
      'GET',
      `/api/v1/routings/${mainRouting.id}?revisionId=${rev2.id}`,
    );
    assert.equal(rev2DetailRes.status, 200);
    assert.equal(rev2DetailRes.json.data.operations.length, 2);

    const addOp30Rev2 = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev2.id}/operations`,
      {
        operationSequence: 30,
        operationCode: 'OP30-WASH',
        operationName: 'Ultrasonic Clean & Pack',
        machineCategoryId: catMilling.id,
        dependsOnOperationSequence: 20,
        isQcRequired: true,
        checkpointType: 'FINAL_CMM',
      },
    );
    assert.equal(addOp30Rev2.status, 201);

    const compareRes = await apiJson(
      baseUrl,
      pm1Session,
      'GET',
      `/api/v1/routings/${mainRouting.id}/revisions/compare?baseRevisionId=${rev1.id}&targetRevisionId=${rev2.id}`,
    );
    assert.equal(compareRes.status, 200);
    assert.equal(compareRes.json.data.added.length, 1);
    assert.equal(compareRes.json.data.added[0].operationCode, 'OP30-WASH');

    // 14. Instantiate Production Work Order (plannedQty = 100) from Rev 1 BEFORE activating Rev 2
    // 14a. Reject if machine override selects machine under active Maintenance Hold
    const heldOverrideAttempt = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/instantiate-production`,
      {
        plannedQty: 100,
        lotNumber: 'LOT-HELD',
        machineAssignments: { [op10Id]: heldMachine.id },
      },
    );
    assert.equal(heldOverrideAttempt.status, 409, 'Machine on maintenance hold must block WO launch');

    // 14b. Reject OPERATOR from instantiating WO (lacks production.orders.create & quality.gates.manage)
    const opInstantiateDenied = await apiJson(
      baseUrl,
      opSession,
      'POST',
      `/api/v1/routings/${mainRouting.id}/instantiate-production`,
      { plannedQty: 100 },
    );
    assert.equal(opInstantiateDenied.status, 403);

    // 14c. Launch valid WO with plannedQty = 100
    const woLaunchRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/instantiate-production`,
      {
        plannedQty: 100,
        lotNumber: 'LOT-RTG-2026-01',
        notes: 'Production Run from Active Rev 1',
      },
    );
    assert.equal(woLaunchRes.status, 201, JSON.stringify(woLaunchRes.json));
    const snapshot = woLaunchRes.json.data.routingSnapshot;
    const wo = woLaunchRes.json.data.workOrder;
    const phases = woLaunchRes.json.data.phases;
    assert.equal(snapshot.revisionNumberSnapshot, 1);
    assert.equal(snapshot.frozenOperationsJson.length, 2);
    assert.equal(wo.authoritativeRoutingId, mainRouting.id);
    assert.equal(phases.length, 2);
    assert.equal(phases[0].authoritativeRoutingOperationId, op10Id);
    assert.equal(phases[1].authoritativeRoutingOperationId, op20Id);

    // Activate Rev 2 AFTER WO creation -> Verify Rev 1 becomes SUPERSEDED & existing WO snapshot remains Rev 1 (2 ops)
    await apiJson(baseUrl, pm1Session, 'POST', `/api/v1/routings/${mainRouting.id}/revisions/${rev2.id}/submit`, {});
    const approveRev2 = await apiJson(
      baseUrl,
      pm2Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev2.id}/approve`,
      { activateImmediately: true },
    );
    assert.equal(approveRev2.status, 200);
    assert.equal(approveRev2.json.data.status, 'ACTIVE');

    const [rev1After] = await db
      .select()
      .from(schema.routingRevisions)
      .where(eq(schema.routingRevisions.id, rev1.id));
    assert.equal(rev1After.status, 'SUPERSEDED');

    // Verify frozen snapshot cannot be mutated even by raw SQL
    await assert.rejects(
      db
        .update(schema.routingProductionSnapshots)
        .set({ revisionNumberSnapshot: 99 })
        .where(eq(schema.routingProductionSnapshots.id, snapshot.id)),
      (err: unknown) => {
        const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message ?? (err as { message?: string })?.message ?? '');
        return /immutable/i.test(msg);
      },
    );

    const woCheckAfterRev2 = await apiJson(baseUrl, pm1Session, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    assert.equal(woCheckAfterRev2.json.data.phases.length, 2, 'Active WO phases must remain frozen from Rev 1');

    // 15. Mandatory Phase-by-Phase Production + QC Gate Verification on WO from Routing
    const p1 = phases[0];
    const p2 = phases[1];

    // Op 20 CANNOT start before Op 10 passes QC
    const earlyOp20 = await apiJson(
      baseUrl,
      opSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p2.id}/stages/${p2.stages[0].id}/start`,
      {},
    );
    assert.equal(earlyOp20.status, 409, 'Op 20 must remain blocked before Op 10 QC approval');

    // Raw SQL stage insert into Op 20 blocked by PostgreSQL sequence-gate trigger
    await assert.rejects(
      db.insert(schema.qcProductionStageLogs).values({
        organizationId: orgA.id,
        workOrderId: wo.id,
        phaseId: p2.id,
        stageOrder: 99,
        stageCode: 'BYPASS',
        stageName: 'Illegal Bypass',
        isFinalStage: false,
        status: 'IN_PROGRESS',
      }),
      (err: unknown) => {
        const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message ?? (err as { message?: string })?.message ?? '');
        return /blocked by Quality Control gate/.test(msg);
      },
    );

    // Start & complete Op 10 (100 units)
    assert.equal(
      (
        await apiJson(
          baseUrl,
          opSession,
          'POST',
          `/api/v1/quality/work-orders/${wo.id}/phases/${p1.id}/stages/${p1.stages[0].id}/start`,
          {},
        )
      ).status,
      200,
    );
    const compP1 = await apiJson(
      baseUrl,
      opSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p1.id}/stages/${p1.stages[0].id}/complete`,
      { outputGoodQty: 100, operatorScrapQty: 0 },
    );
    assert.equal(compP1.status, 200);
    const inspP1 = compP1.json.data.inspection;
    assert.ok(inspP1);

    // Op 20 still blocked while Op 10 QC inspection is PENDING
    const pendingOp20 = await apiJson(
      baseUrl,
      opSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p2.id}/stages/${p2.stages[0].id}/start`,
      {},
    );
    assert.equal(pendingOp20.status, 409);

    // Record out-of-spec measurement -> Submit -> Partial Accept (70 Accept / 20 Rework / 10 Reject) concurrently
    await apiJson(
      baseUrl,
      qcSession,
      'POST',
      `/api/v1/quality/inspections/${inspP1.id}/measurements`,
      {
        samples: [
          {
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 50.15,
            equipmentId: validEq.id,
          },
        ],
      },
    );
    assert.equal(
      (
        await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${inspP1.id}/submit`, {
          remarks: '10 oversize rejected, 20 reworkable',
        })
      ).status,
      200,
    );

    const [disp1, disp2] = await Promise.all([
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${inspP1.id}/disposition`, {
        decision: 'PARTIAL_ACCEPT',
        acceptedQty: 70,
        reworkQty: 20,
        rejectedQty: 10,
        reworkInstructions: 'Skim turn 20 parts to 50.00mm',
        rejectionReasonCode: 'UNDERSIZE',
        rejectionReasonDescription: '10 units undersize scrap',
      }),
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${inspP1.id}/disposition`, {
        decision: 'PARTIAL_ACCEPT',
        acceptedQty: 70,
        reworkQty: 20,
        rejectedQty: 10,
      }),
    ]);
    assert.deepEqual([disp1.status, disp2.status].sort((a, b) => a - b), [200, 409]);

    const woAfterPartial = await apiJson(baseUrl, pm1Session, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    assert.equal(woAfterPartial.json.data.phases[1].eligibleInputQty, '70.000');
    assert.equal(woAfterPartial.json.data.phases[1].status, 'RELEASED_TO_PRODUCTION');

    // Now Op 20 CAN start on the 70 accepted units!
    const op20Start = await apiJson(
      baseUrl,
      opSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p2.id}/stages/${p2.stages[0].id}/start`,
      {},
    );
    assert.equal(op20Start.status, 200);

    // 16. Mandatory Per-Phase QC Gate Enforcement Across ALL Phases (Zero Intermediate Bypass)
    // 16a. Attempting to create a routing operation or work order with isQcRequired: false is rejected (400)
    const nonQcRoutingAttempt = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Bypass Attempt Routing',
      partId: partSecond.id,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10-BYP',
          operationName: 'Blanking',
          machineCategoryId: catTurning.id,
          isQcRequired: true,
        },
        {
          operationSequence: 20,
          operationCode: 'OP20-BYP',
          operationName: 'Deburr Bypass Attempt',
          machineCategoryId: catMilling.id,
          dependsOnOperationSequence: 10,
          isQcRequired: false,
        },
      ],
    });
    assert.equal(nonQcRoutingAttempt.status, 400, 'Routing operations cannot opt out of mandatory QC');

    const nonQcDirectWoAttempt = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      '/api/v1/quality/work-orders',
      {
        partNumberSnapshot: 'ROL-COLLAR-25',
        partDescriptionSnapshot: 'Milled Spacer Collar 25mm',
        plannedQty: 10,
        phases: [
          {
            phaseNumber: 10,
            phaseCode: 'PH10',
            phaseName: 'Direct Phase 10',
            isQcRequired: false,
            isFinalPhase: true,
            stages: [
              { stageOrder: 1, stageCode: 'STG1', stageName: 'Run', isFinalStage: true },
            ],
          },
        ],
      },
    );
    assert.equal(nonQcDirectWoAttempt.status, 400, 'Direct WO creation cannot disable mandatory QC');

    // 16b. DB Triggers (0027) reject raw SQL is_qc_required = false on routing_operations and qc_production_phases
    await assert.rejects(
      db
        .update(schema.routingOperations)
        .set({ isQcRequired: false })
        .where(eq(schema.routingOperations.id, op10Id)),
      (err: unknown) => {
        const msg = String(
          (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
            (err as { message?: string })?.message ??
            '',
        );
        return /mandatory Quality Control/i.test(msg);
      },
    );

    await assert.rejects(
      db
        .update(schema.qcProductionPhases)
        .set({ isQcRequired: false })
        .where(eq(schema.qcProductionPhases.id, p2.id)),
      (err: unknown) => {
        const msg = String(
          (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
            (err as { message?: string })?.message ??
            '',
        );
        return /mandatory Quality Control/i.test(msg);
      },
    );

    // 16c. Valid 3-Phase Routing (Op 10 -> Op 20 [default phase gate] -> Op 30 [FINAL_CMM])
    const threeOpCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Collar 3-Op Full QC Process',
      partId: partSecond.id,
      isDefaultForPart: true,
      operations: [
        {
          operationSequence: 10,
          operationCode: 'OP10-CUT',
          operationName: 'Blanking',
          machineCategoryId: catTurning.id,
          isQcRequired: true,
          checkpointType: 'IN_PROCESS_PHASE',
          qualityGateId: gateTurn.id,
          inspectionPlanId: planV1.id,
        },
        {
          operationSequence: 20,
          operationCode: 'OP20-DEBURR',
          operationName: 'Vibro Deburr (Default QC Gate)',
          machineCategoryId: catMilling.id,
          dependsOnOperationSequence: 10,
          isQcRequired: true,
          checkpointType: 'IN_PROCESS_PHASE',
        },
        {
          operationSequence: 30,
          operationCode: 'OP30-CMM',
          operationName: 'Final Dimensional Check',
          machineCategoryId: catTurning.id,
          dependsOnOperationSequence: 20,
          isQcRequired: true,
          checkpointType: 'FINAL_CMM',
          qualityGateId: gateTurn.id,
          inspectionPlanId: planV1.id,
        },
      ],
    });
    assert.equal(threeOpCreate.status, 201);
    const fullQcRouting = threeOpCreate.json.data.routing;
    const fullQcRev = threeOpCreate.json.data.selectedRevision;
    await apiJson(baseUrl, pm1Session, 'POST', `/api/v1/routings/${fullQcRouting.id}/revisions/${fullQcRev.id}/submit`, {});
    await apiJson(baseUrl, pm2Session, 'POST', `/api/v1/routings/${fullQcRouting.id}/revisions/${fullQcRev.id}/approve`, {
      activateImmediately: true,
    });

    // 16d. Rejection scenario WO: QC FAIL/scrap on Op 10 keeps Op 20 LOCKED with 0 eligible qty
    const rejWoRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${fullQcRouting.id}/instantiate-production`,
      { plannedQty: 20, lotNumber: 'LOT-REJ-20' },
    );
    assert.equal(rejWoRes.status, 201);
    const rejWo = rejWoRes.json.data.workOrder;
    const [rp1, rp2] = rejWoRes.json.data.phases;
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${rejWo.id}/phases/${rp1.id}/stages/${rp1.stages[0].id}/start`, {});
    const rp1Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${rejWo.id}/phases/${rp1.id}/stages/${rp1.stages[0].id}/complete`, {
      outputGoodQty: 20,
      operatorScrapQty: 0,
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${rp1Comp.json.data.inspection.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.25, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${rp1Comp.json.data.inspection.id}/submit`, {});
    const rp1FailDisp = await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${rp1Comp.json.data.inspection.id}/disposition`, {
      decision: 'FAIL',
      acceptedQty: 0,
      reworkQty: 0,
      rejectedQty: 20,
      rejectionReasonCode: 'SCRAP_DIM',
      rejectionReasonDescription: 'All 20 units out of spec',
    });
    assert.equal(rp1FailDisp.status, 200);
    const rejWoDetail = await apiJson(baseUrl, pm1Session, 'GET', `/api/v1/quality/work-orders/${rejWo.id}`);
    assert.equal(rejWoDetail.json.data.phases[0].status, 'QC_FAILED');
    assert.equal(rejWoDetail.json.data.phases[0].qcReleasedQty, '0.000');
    assert.equal(rejWoDetail.json.data.phases[0].qcScrapQty, '20.000');
    assert.equal(rejWoDetail.json.data.phases[1].status, 'LOCKED');
    assert.equal(rejWoDetail.json.data.phases[1].eligibleInputQty, '0.000');
    const rejStartOp20 = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${rejWo.id}/phases/${rp2.id}/stages/${rp2.stages[0].id}/start`, {});
    assert.equal(rejStartOp20.status, 409, 'Rejected upstream phase must keep next phase LOCKED');

    // 16e. Full 3-Phase Partial-Accept + Rework + Intermediate QC Handover + Final QC Work Order (plannedQty = 50)
    const passWoRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${fullQcRouting.id}/instantiate-production`,
      { plannedQty: 50, lotNumber: 'LOT-FULL-QC-50' },
    );
    assert.equal(passWoRes.status, 201);
    const pWo = passWoRes.json.data.workOrder;
    const [pp1, pp2, pp3] = passWoRes.json.data.phases;
    assert.equal(pp1.isQcRequired, true);
    assert.equal(pp2.isQcRequired, true);
    assert.equal(pp3.isQcRequired, true);

    // Complete Op 10 (50 units) -> transitions to AWAITING_QC, creates PENDING_QC handover, blocks further production on Op 10, locks Op 20
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/start`, {});
    const [pp1Comp, pp1CompConcurrent] = await Promise.all([
      apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/complete`, { outputGoodQty: 50, operatorScrapQty: 0 }),
      apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/complete`, { outputGoodQty: 50, operatorScrapQty: 0 }),
    ]);
    assert.deepEqual([pp1Comp.status, pp1CompConcurrent.status].sort((a, b) => a - b), [200, 409]);
    const pp1Winner = pp1Comp.status === 200 ? pp1Comp : pp1CompConcurrent;
    assert.ok(pp1Winner.json.data.handover);
    assert.equal(pp1Winner.json.data.handover.status, 'PENDING_QC');
    assert.ok(pp1Winner.json.data.inspection);

    // Further logging on completed Op 10 blocked; Op 20 blocked before Op 10 QC disposition; raw SQL bypass blocked by trigger
    const pp1ExtraStart = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/start`, {});
    assert.equal(pp1ExtraStart.status, 409);
    const pp2PrematureStart = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/start`, {});
    assert.equal(pp2PrematureStart.status, 409);
    await assert.rejects(
      db
        .update(schema.qcProductionPhases)
        .set({ status: 'QC_PASSED', qcReleasedQty: '50.000' })
        .where(eq(schema.qcProductionPhases.id, pp2.id)),
      (err: unknown) => {
        const msg = String(
          (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
            (err as { message?: string })?.message ??
            '',
        );
        return /QC handover and approved QC inspection/i.test(msg);
      },
    );

    // Partial accept Op 10: 30 accepted / 15 rework / 5 scrap -> Op 20 gets ONLY 30.000; 15 rework isolated until reinspection
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp1Winner.json.data.inspection.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.10, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp1Winner.json.data.inspection.id}/submit`, {});
    const [pp1DispA, pp1DispB] = await Promise.all([
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${pp1Winner.json.data.inspection.id}/disposition`, {
        decision: 'PARTIAL_ACCEPT',
        acceptedQty: 30,
        reworkQty: 15,
        rejectedQty: 5,
        reworkInstructions: 'Skim 15 units',
        rejectionReasonCode: 'OUT_OF_TOL',
        rejectionReasonDescription: '5 units scrapped',
      }),
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${pp1Winner.json.data.inspection.id}/disposition`, {
        decision: 'PARTIAL_ACCEPT',
        acceptedQty: 30,
        reworkQty: 15,
        rejectedQty: 5,
      }),
    ]);
    assert.deepEqual([pp1DispA.status, pp1DispB.status].sort((a, b) => a - b), [200, 409]);
    const pp1DispWinner = pp1DispA.status === 200 ? pp1DispA : pp1DispB;
    const reworkOrderId = pp1DispWinner.json.data.reworkOrderId as string;
    assert.ok(reworkOrderId, 'Partial accept rework qty must open isolated rework order');

    const pWoMid1 = await apiJson(baseUrl, pm1Session, 'GET', `/api/v1/quality/work-orders/${pWo.id}`);
    assert.equal(pWoMid1.json.data.phases[0].qcReleasedQty, '30.000');
    assert.equal(pWoMid1.json.data.phases[0].qcReworkQty, '15.000');
    assert.equal(pWoMid1.json.data.phases[0].qcScrapQty, '5.000');
    assert.equal(pWoMid1.json.data.phases[1].eligibleInputQty, '30.000');

    // Op 20 starts with 30.000; cannot report > 30.000 (rework/scrap excluded!)
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/start`, {});
    const pp2OverReport = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/complete`, {
      outputGoodQty: 35,
      operatorScrapQty: 0,
    });
    assert.equal(pp2OverReport.status, 400, 'Downstream phase cannot exceed QC-released input quantity');

    // Complete Op 20 cleanly (30 units) -> MUST create PENDING_QC handover & inspection and lock Op 30!
    const pp2Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/complete`, {
      outputGoodQty: 30,
      operatorScrapQty: 0,
    });
    assert.equal(pp2Comp.status, 200);
    assert.ok(pp2Comp.json.data.handover, 'Intermediate Op 20 MUST create a mandatory QC handover');
    assert.equal(pp2Comp.json.data.handover.status, 'PENDING_QC');
    assert.ok(pp2Comp.json.data.inspection, 'Intermediate Op 20 MUST create a mandatory QC inspection');

    // Complete Op 10 rework (12 good + 3 rework scrap) -> child reinspection required before isolation lifts
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/rework-orders/${reworkOrderId}/start`, {});
    const rwComp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/rework-orders/${reworkOrderId}/complete`, {
      completedReworkQty: 12,
      scrapDuringReworkQty: 3,
      notes: '12 recovered, 3 scrapped during rework',
    });
    assert.equal(rwComp.status, 200);
    assert.ok(rwComp.json.data.reinspection, 'Rework must require child reinspection');

    // Submit & pass child reinspection -> since Op 20 already started with 30, 12 accepted rework units remain isolated in qcHeldQty, and total scrap excludes accepted
    const rwReinspId = rwComp.json.data.reinspection.id as string;
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${rwReinspId}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.0, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${rwReinspId}/submit`, {});
    const rwReinspDisp = await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${rwReinspId}/disposition`, {
      decision: 'PASS',
      acceptedQty: 12,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(rwReinspDisp.status, 200);
    const pWoAfterRw = await apiJson(baseUrl, pm1Session, 'GET', `/api/v1/quality/work-orders/${pWo.id}`);
    assert.equal(pWoAfterRw.json.data.phases[0].qcReleasedQty, '30.000');
    assert.equal(pWoAfterRw.json.data.phases[0].qcHeldQty, '12.000');
    assert.equal(pWoAfterRw.json.data.phases[0].qcReworkQty, '0.000');
    assert.equal(pWoAfterRw.json.data.phases[0].qcScrapQty, '8.000');

    // Op 30 MUST remain blocked until intermediate Op 20 receives QC PASS disposition!
    const pp3Blocked = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp3.id}/stages/${pp3.stages[0].id}/start`, {});
    assert.equal(pp3Blocked.status, 409, 'Op 30 must remain LOCKED until intermediate Op 20 passes QC');

    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp2Comp.json.data.inspection.id}/submit`, {});
    const pp2Disp = await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${pp2Comp.json.data.inspection.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 30,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(pp2Disp.status, 200);

    // Op 30 (final phase) now starts on 30 units and completes -> must still create AWAITING_QC handover before Finished Goods!
    const pp3Start = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp3.id}/stages/${pp3.stages[0].id}/start`, {});
    assert.equal(pp3Start.status, 200, 'Op 30 unlocks only after intermediate Op 20 passes QC');
    const pp3Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp3.id}/stages/${pp3.stages[0].id}/complete`, {
      outputGoodQty: 30,
      operatorScrapQty: 0,
    });
    assert.equal(pp3Comp.status, 200);
    assert.ok(pp3Comp.json.data.handover);
    assert.ok(pp3Comp.json.data.inspection);

    const fgBeforeFinalQc = await apiJson(baseUrl, qcSession, 'GET', `/api/v1/quality/finished-goods-eligibility?workOrderId=${pWo.id}`);
    assert.equal(fgBeforeFinalQc.status, 200);
    assert.equal(fgBeforeFinalQc.json.data.length, 0, 'Finished goods eligibility must be empty before final QC disposition');

    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp3Comp.json.data.inspection.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.0, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp3Comp.json.data.inspection.id}/submit`, {});
    const pp3Disp = await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${pp3Comp.json.data.inspection.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 30,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(pp3Disp.status, 200);

    const fgAfterFinalQc = await apiJson(baseUrl, qcSession, 'GET', `/api/v1/quality/finished-goods-eligibility?workOrderId=${pWo.id}`);
    assert.equal(fgAfterFinalQc.status, 200);
    assert.equal(fgAfterFinalQc.json.data.length, 1);
    assert.equal(fgAfterFinalQc.json.data[0].eligibility.eligibleQty, '30.000');

    // 17. Verify Module 1 Dashboard KPIs & Module 25 engineering_routing_register Report
    const dashRes = await apiJson(baseUrl, superSession, 'GET', '/api/v1/dashboard/cockpit');
    assert.equal(dashRes.status, 200);
    const kpiKeys = (dashRes.json.data.engineering.kpis as Array<{ key: string; value: number }>).map(
      (k) => k.key,
    );
    assert.ok(kpiKeys.includes('active_routing_plans'));
    assert.ok(kpiKeys.includes('routing_revisions_pending_approval'));
    assert.ok(kpiKeys.includes('parts_without_active_routing'));
    assert.ok(kpiKeys.includes('routing_ops_requiring_qc'));

    const activePlanKpi = (
      dashRes.json.data.engineering.kpis as Array<{ key: string; value: number }>
    ).find((k) => k.key === 'active_routing_plans');
    assert.ok((activePlanKpi?.value ?? 0) >= 2, 'Should reflect seeded active routing plans');

    const reportRes = await apiJson(
      baseUrl,
      superSession,
      'GET',
      '/api/v1/reports/views/engineering_routing_register?page=1&limit=25',
    );
    assert.equal(reportRes.status, 200);
    assert.ok(reportRes.json.data.rows.length >= 2, 'Routing register report should return active routings');
    const firstRow = reportRes.json.data.rows.find(
      (r: { routingCode: string }) => r.routingCode === mainRouting.routingCode,
    );
    assert.ok(firstRow);
    assert.equal(firstRow.partNumber, 'ROL-FLANGE-50');
    assert.equal(firstRow.activeRevisionNumber, 2);

    // 18. Integrity & Edge-Case Hardening Regressions (Migration 0026 + Service Validations)
    // 18a. Trigger on routing_operation_documents blocks raw SQL mutation on non-DRAFT revision
    await assert.rejects(
      db
        .delete(schema.routingOperationDocuments)
        .where(eq(schema.routingOperationDocuments.id, docLinkId)),
      (err: unknown) => {
        const msg = String(
          (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
            (err as { message?: string })?.message ??
            '',
        );
        return /immutable|not DRAFT/i.test(msg);
      },
    );

    // 18b. Cross-part bomRevisionId rejected even without bomId, plus updateDraftRevision validation
    const { bomRevSecond } = await db.transaction(async (tx) => {
      const [hdr2] = await tx
        .insert(schema.bomHeaders)
        .values({
          bomNumber: 'BOM-COLLAR-25',
          parentPartId: partSecond.id,
          description: 'Collar BOM',
          isActive: true,
          createdBy: prodMgr1.id,
        })
        .returning();
      const [rev2b] = await tx
        .insert(schema.bomRevisions)
        .values({
          bomId: hdr2.id,
          revisionNumber: 1,
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          activatedBy: prodMgr1.id,
          activatedAt: new Date(),
          createdBy: prodMgr1.id,
        })
        .returning();
      await tx
        .update(schema.bomHeaders)
        .set({ activeRevisionId: rev2b.id })
        .where(eq(schema.bomHeaders.id, hdr2.id));
      return { bomRevSecond: rev2b };
    });

    const crossBomCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Cross Part BOM Bad',
      partId: partMain.id,
      bomRevisionId: bomRevSecond.id,
    });
    assert.equal(crossBomCreate.status, 400);

    const crossBomNewRev = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions`,
      { bomRevisionId: bomRevSecond.id },
    );
    assert.equal(crossBomNewRev.status, 400);

    const rev3Res = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions`,
      { copyFromRevisionId: rev2.id, effectiveFrom: '2026-06-01' },
    );
    assert.equal(rev3Res.status, 201);
    const rev3 = rev3Res.json.data;

    const patchBadDateRes = await apiJson(
      baseUrl,
      pm1Session,
      'PATCH',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev3.id}`,
      { effectiveTo: '2026-05-01' },
    );
    assert.equal(patchBadDateRes.status, 400);

    const patchCrossBomRes = await apiJson(
      baseUrl,
      pm1Session,
      'PATCH',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev3.id}`,
      { bomRevisionId: bomRevSecond.id },
    );
    assert.equal(patchCrossBomRes.status, 400);

    // 18c. Unsorted operations array on create + full-revision reorder/update dependency protection
    const unsortedCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Unsorted Input Allowed',
      partId: partSecond.id,
      operations: [
        {
          operationSequence: 20,
          operationCode: 'OP20-OUT',
          operationName: 'Secondary Mill',
          machineCategoryId: catMilling.id,
          dependsOnOperationSequence: 10,
        },
        {
          operationSequence: 10,
          operationCode: 'OP10-IN',
          operationName: 'Primary Turn',
          machineCategoryId: catTurning.id,
        },
      ],
    });
    assert.equal(unsortedCreate.status, 201, JSON.stringify(unsortedCreate.json));
    const uRouting = unsortedCreate.json.data.routing;
    const uRev = unsortedCreate.json.data.selectedRevision;
    const uOp10 = unsortedCreate.json.data.operations.find(
      (o: { operationCode: string }) => o.operationCode === 'OP10-IN',
    );
    assert.ok(uOp10);

    // Partial reorder colliding with untouched seq 20 must fail with 400
    const partialCollisionReorder = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${uRouting.id}/revisions/${uRev.id}/operations/reorder`,
      {
        items: [{ operationId: uOp10.id, operationSequence: 20, dependsOnOperationSequence: null }],
      },
    );
    assert.equal(partialCollisionReorder.status, 400);

    // Updating Op 10 sequence directly while Op 20 depends on 10 must fail with 409
    const depLockUpdate = await apiJson(
      baseUrl,
      pm1Session,
      'PUT',
      `/api/v1/routings/${uRouting.id}/revisions/${uRev.id}/operations/${uOp10.id}`,
      {
        operationSequence: 15,
        operationCode: 'OP10-IN',
        operationName: 'Primary Turn',
        machineCategoryId: catTurning.id,
      },
    );
    assert.equal(depLockUpdate.status, 409);

    // 18d. Reject with notes + inactive doc attach guard + machineAssignments key/category guard
    await apiJson(baseUrl, pm1Session, 'POST', `/api/v1/routings/${mainRouting.id}/revisions/${rev3.id}/submit`, {});
    const rejectWithNotes = await apiJson(
      baseUrl,
      pm2Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/revisions/${rev3.id}/reject`,
      { notes: 'Add fixture clamping instructions' },
    );
    assert.equal(rejectWithNotes.status, 200);
    assert.equal(rejectWithNotes.json.data.status, 'DRAFT');
    assert.equal(rejectWithNotes.json.data.notes, 'Add fixture clamping instructions');

    const badMachineKeyLaunch = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/instantiate-production`,
      {
        plannedQty: 10,
        machineAssignments: { [partMain.id]: turnMachine.id },
      },
    );
    assert.equal(badMachineKeyLaunch.status, 400);

    const wrongCategoryOverride = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${mainRouting.id}/instantiate-production`,
      {
        plannedQty: 10,
        machineAssignments: { [op20Id]: turnMachine.id },
      },
    );
    assert.ok([400, 409].includes(wrongCategoryOverride.status));

    // 19. Final Acceptance Regression: Legacy Routing Protection (A.1-A.5) & DB Release Integrity (B.1-B.7)
    // A.1: Seed legacy pre-0027 ACTIVE and APPROVED routing revisions with is_qc_required = false + historical snapshot
    const legacySetup = await db.transaction(async (tx) => {
      await tx.execute(sql`ALTER TABLE routing_operations DISABLE TRIGGER trg_guard_routing_op_mandatory_qc`);
      try {
        const [legHdr] = await tx
          .insert(schema.routingHeaders)
          .values({
            organizationId: orgA.id,
            routingCode: 'RTG-LEGACY-01',
            routingName: 'Legacy Routing Before 0027',
            partId: partSecond.id,
            isDefaultForPart: false,
            isActive: true,
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        const [legRevActive] = await tx
          .insert(schema.routingRevisions)
          .values({
            organizationId: orgA.id,
            routingId: legHdr.id,
            revisionNumber: 1,
            status: 'DRAFT',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        const [legOp10] = await tx
          .insert(schema.routingOperations)
          .values({
            organizationId: orgA.id,
            routingRevisionId: legRevActive.id,
            operationSequence: 10,
            operationCode: 'LEG-OP10',
            operationName: 'Legacy Cut',
            machineCategoryId: catTurning.id,
            isQcRequired: true,
            checkpointType: 'IN_PROCESS_PHASE',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        const [legOp20] = await tx
          .insert(schema.routingOperations)
          .values({
            organizationId: orgA.id,
            routingRevisionId: legRevActive.id,
            operationSequence: 20,
            operationCode: 'LEG-OP20',
            operationName: 'Legacy Deburr (No QC Flag)',
            machineCategoryId: catMilling.id,
            dependsOnOperationSequence: 10,
            isQcRequired: false,
            checkpointType: 'IN_PROCESS_PHASE',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        await tx
          .update(schema.routingRevisions)
          .set({
            status: 'ACTIVE',
            approvedBy: prodMgr2.id,
            approvedAt: new Date(),
            activatedBy: prodMgr2.id,
            activatedAt: new Date(),
          })
          .where(eq(schema.routingRevisions.id, legRevActive.id));

        await tx
          .update(schema.routingHeaders)
          .set({ activeRevisionId: legRevActive.id })
          .where(eq(schema.routingHeaders.id, legHdr.id));

        const [legRevApprovedOld] = await tx
          .insert(schema.routingRevisions)
          .values({
            organizationId: orgA.id,
            routingId: legHdr.id,
            revisionNumber: 2,
            status: 'DRAFT',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        await tx.insert(schema.routingOperations).values([
          {
            organizationId: orgA.id,
            routingRevisionId: legRevApprovedOld.id,
            operationSequence: 10,
            operationCode: 'LEG-OP10',
            operationName: 'Legacy Cut',
            machineCategoryId: catTurning.id,
            isQcRequired: true,
            checkpointType: 'IN_PROCESS_PHASE',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          },
          {
            organizationId: orgA.id,
            routingRevisionId: legRevApprovedOld.id,
            operationSequence: 20,
            operationCode: 'LEG-OP20',
            operationName: 'Legacy Deburr (No QC Flag)',
            machineCategoryId: catMilling.id,
            dependsOnOperationSequence: 10,
            isQcRequired: false,
            checkpointType: 'IN_PROCESS_PHASE',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          },
        ]);

        await tx
          .update(schema.routingRevisions)
          .set({
            status: 'APPROVED',
            approvedBy: prodMgr2.id,
            approvedAt: new Date(),
          })
          .where(eq(schema.routingRevisions.id, legRevApprovedOld.id));

        const [histWo] = await tx
          .insert(schema.qcProductionWorkOrders)
          .values({
            organizationId: orgA.id,
            workOrderNumber: 'WO-HIST-0001',
            sourceType: 'MANUFACTURING',
            partId: partSecond.id,
            partNumberSnapshot: partSecond.partNumber,
            partDescriptionSnapshot: partSecond.partDescription,
            plannedQty: '10.000',
            authoritativeRoutingId: legHdr.id,
            status: 'COMPLETED',
            createdBy: prodMgr1.id,
            updatedBy: prodMgr1.id,
          })
          .returning();

        const [histSnap] = await tx
          .insert(schema.routingProductionSnapshots)
          .values({
            organizationId: orgA.id,
            workOrderId: histWo.id,
            routingId: legHdr.id,
            routingRevisionId: legRevActive.id,
            partId: partSecond.id,
            routingCodeSnapshot: legHdr.routingCode,
            routingNameSnapshot: legHdr.routingName,
            revisionNumberSnapshot: 1,
            frozenOperationsJson: [
              {
                routingOperationId: legOp10.id,
                operationSequence: 10,
                operationCode: 'LEG-OP10',
                operationName: 'Legacy Cut',
                workInstructions: null,
                machineCategoryId: catTurning.id,
                machineCategoryCode: 'CNC_TURNING',
                machineCategoryName: 'CNC Turning',
                eligibleMachineIds: [],
                eligibleMachineCodes: [],
                setupTime: null,
                cycleTime: null,
                timeUnit: 'MINUTES',
                expectedOutputBasis: 'PER_PIECE',
                expectedOutputQty: '1.000',
                inputOutputRatio: '1.0000',
                dependsOnOperationSequence: null,
                isQcRequired: true,
                checkpointType: 'IN_PROCESS_PHASE',
                qualityGateId: null,
                inspectionPlanId: null,
                requiredSkills: [],
                documentIds: [],
                operationNotes: null,
              },
              {
                routingOperationId: legOp20.id,
                operationSequence: 20,
                operationCode: 'LEG-OP20',
                operationName: 'Legacy Deburr (No QC Flag)',
                workInstructions: null,
                machineCategoryId: catMilling.id,
                machineCategoryCode: 'CNC_MILLING',
                machineCategoryName: 'CNC Milling',
                eligibleMachineIds: [],
                eligibleMachineCodes: [],
                setupTime: null,
                cycleTime: null,
                timeUnit: 'MINUTES',
                expectedOutputBasis: 'PER_PIECE',
                expectedOutputQty: '1.000',
                inputOutputRatio: '1.0000',
                dependsOnOperationSequence: 10,
                isQcRequired: false,
                checkpointType: 'IN_PROCESS_PHASE',
                qualityGateId: null,
                inspectionPlanId: null,
                requiredSkills: [],
                documentIds: [],
                operationNotes: null,
              },
            ],
            capturedByUserId: prodMgr1.id,
          })
          .returning();

        return { legHdr, legRevActive, legRevApprovedOld, histSnap };
      } finally {
        await tx.execute(sql`ALTER TABLE routing_operations ENABLE TRIGGER trg_guard_routing_op_mandatory_qc`);
      }
    });

    // A.4: Activating an older APPROVED revision containing is_qc_required = false must fail with 409
    const activateLegacyFail = await apiJson(
      baseUrl,
      pm2Session,
      'POST',
      `/api/v1/routings/${legacySetup.legHdr.id}/revisions/${legacySetup.legRevApprovedOld.id}/activate`,
      {},
    );
    assert.equal(activateLegacyFail.status, 409, 'Activating legacy non-QC revision must be blocked');

    // A.4 (cloning): Cloning a legacy revision upgrades all cloned operations to isQcRequired = true
    const cloneLegacyDraft = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${legacySetup.legHdr.id}/revisions`,
      { copyFromRevisionId: legacySetup.legRevActive.id },
    );
    assert.equal(cloneLegacyDraft.status, 201);
    const clonedDetail = await apiJson(
      baseUrl,
      pm1Session,
      'GET',
      `/api/v1/routings/${legacySetup.legHdr.id}?revisionId=${cloneLegacyDraft.json.data.id}`,
    );
    assert.equal(
      clonedDetail.json.data.operations.every((o: { isQcRequired: boolean }) => o.isQcRequired === true),
      true,
      'Cloning a legacy revision must upgrade every operation to mandatory QC',
    );

    // A.2 & A.5: New WO instantiated from legacy ACTIVE revision enforces mandatory QC on WO phases & new snapshot
    const legacyNewWoRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${legacySetup.legHdr.id}/instantiate-production`,
      { routingRevisionId: legacySetup.legRevActive.id, plannedQty: 15 },
    );
    assert.equal(legacyNewWoRes.status, 201);
    assert.equal(
      legacyNewWoRes.json.data.phases.every((p: { isQcRequired: boolean }) => p.isQcRequired === true),
      true,
      'New WO from legacy revision must mark all phases isQcRequired = true',
    );
    assert.equal(
      legacyNewWoRes.json.data.routingSnapshot.frozenOperationsJson.every(
        (op: { isQcRequired: boolean }) => op.isQcRequired === true,
      ),
      true,
      'New routing snapshot must mark every operation isQcRequired = true',
    );

    // A.3: Verify pre-existing historical snapshot remains unchanged
    const [histSnapAfter] = await db
      .select()
      .from(schema.routingProductionSnapshots)
      .where(eq(schema.routingProductionSnapshots.id, legacySetup.histSnap.id));
    assert.equal(histSnapAfter.frozenOperationsJson[1].isQcRequired, false);

    // B.1-B.7: Database release integrity assertions against 0028 triggers
    const dbWoRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${fullQcRouting.id}/instantiate-production`,
      { plannedQty: 20, lotNumber: 'LOT-DB-SEC-20' },
    );
    assert.equal(dbWoRes.status, 201);
    const dbWo = dbWoRes.json.data.workOrder;
    const [dP1, dP2, dP3] = dbWoRes.json.data.phases;

    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP1.id}/stages/${dP1.stages[0].id}/start`, {});
    const dP1Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP1.id}/stages/${dP1.stages[0].id}/complete`, {
      outputGoodQty: 20,
      operatorScrapQty: 0,
    });
    const dInsp1Id = dP1Comp.json.data.inspection.id as string;
    const dHandover1Id = dP1Comp.json.data.handover.id as string;

    // B.3 (PENDING inspection cannot release via SQL)
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET status = 'QC_PASSED', qc_released_qty = 20 WHERE id = $1`,
        [dP1.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // Submit measurements & transition inspDP1 -> SUBMITTED (still NOT dispositioned!)
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${dInsp1Id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.10, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${dInsp1Id}/submit`, {});

    // B.3 (SUBMITTED inspection without disposition STILL cannot release via SQL!)
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET status = 'QC_PASSED', qc_released_qty = 20 WHERE id = $1`,
        [dP1.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // B.1 (Handover for another phase / wrong WO rejected)
    await assert.rejects(
      pool.query(
        `INSERT INTO qc_phase_handovers (organization_id, handover_number, work_order_id, phase_id, handover_qty, status, handed_over_by_user_id)
         VALUES ($1, 'HND-BAD-01', $2, $3, 10, 'PENDING_QC', $4)`,
        [orgA.id, rejWo.id, dP2.id, prodMgr1.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // B.2 (Inspection for wrong phase/WO or wrong handover rejected; non-final inspection cannot create FG eligibility)
    await assert.rejects(
      pool.query(
        `INSERT INTO quality_inspections (organization_id, inspection_number, inspection_type, checkpoint_type, status, work_order_id, phase_id, inspected_qty, inspector_user_id, created_by, updated_by)
         VALUES ($1, 'INSP-BAD-WO', 'PHASE_GATE', 'IN_PROCESS_PHASE', 'PENDING', $2, $3, 10, $4, $4, $4)`,
        [orgA.id, rejWo.id, dP1.id, qcHead.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO quality_inspections (organization_id, inspection_number, inspection_type, checkpoint_type, status, work_order_id, phase_id, handover_id, inspected_qty, inspector_user_id, created_by, updated_by)
         VALUES ($1, 'INSP-BAD-HND', 'PHASE_GATE', 'IN_PROCESS_PHASE', 'PENDING', $2, $3, $4, 10, $5, $5, $5)`,
        [orgA.id, dbWo.id, dP2.id, dHandover1Id, qcHead.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET status = 'QC_PASSED', qc_released_qty = 10 WHERE id = $1`,
        [dP2.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // B.3 (FAILED inspection on rejWo cannot release via SQL)
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET qc_released_qty = 5 WHERE id = $1`,
        [rp1.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // B.5 & B.6 (Direct SQL cannot finalize SUBMITTED inspection with inconsistent qty or self-approval)
    await assert.rejects(
      pool.query(
        `UPDATE quality_inspections SET status = 'PARTIALLY_ACCEPTED', accepted_qty = 15, rework_qty = 10, rejected_qty = 0, approved_by_user_id = $1 WHERE id = $2`,
        [superAdminUser.id, dInsp1Id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
    await assert.rejects(
      pool.query(
        `UPDATE quality_inspections SET status = 'PASSED', accepted_qty = 20, rework_qty = 0, rejected_qty = 0, approved_by_user_id = $1 WHERE id = $2`,
        [qcHead.id, dInsp1Id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // Approve valid partial disposition (12 accepted / 5 rework / 3 scrap)
    const dP1Disp = await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${dInsp1Id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 12,
      reworkQty: 5,
      rejectedQty: 3,
    });
    assert.equal(dP1Disp.status, 200);

    // B.4 & B.5 & B.6: Direct SQL cannot exceed approved accepted_qty (12) on dP1 or inflate dP2 eligible_input_qty or unlock dP3
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET qc_released_qty = 17 WHERE id = $1`,
        [dP1.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET eligible_input_qty = 15 WHERE id = $1`,
        [dP2.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
    await assert.rejects(
      pool.query(
        `UPDATE qc_production_phases SET status = 'RELEASED_TO_PRODUCTION', eligible_input_qty = 12 WHERE id = $1`,
        [dP3.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // Non-final phase approved inspection cannot seed FG eligibility via SQL (B.2)
    await assert.rejects(
      pool.query(
        `INSERT INTO qc_finished_goods_eligibility (organization_id, work_order_id, final_inspection_id, eligible_qty, status, verified_by_user_id)
         VALUES ($1, $2, $3, 12, 'ELIGIBLE', $4)`,
        [orgA.id, dbWo.id, dInsp1Id, superAdminUser.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );

    // Run dP2 -> QC -> dP3 -> concurrent disposition (B.7) -> verify FG eligibility capped at 12.000
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP2.id}/stages/${dP2.stages[0].id}/start`, {});
    const dP2Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP2.id}/stages/${dP2.stages[0].id}/complete`, { outputGoodQty: 12, operatorScrapQty: 0 });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${dP2Comp.json.data.inspection.id}/submit`, {});
    await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${dP2Comp.json.data.inspection.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 12,
      reworkQty: 0,
      rejectedQty: 0,
    });
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP3.id}/stages/${dP3.stages[0].id}/start`, {});
    const dP3Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${dbWo.id}/phases/${dP3.id}/stages/${dP3.stages[0].id}/complete`, { outputGoodQty: 12, operatorScrapQty: 0 });
    const dInsp3Id = dP3Comp.json.data.inspection.id as string;
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${dInsp3Id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.0, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${dInsp3Id}/submit`, {});

    const [finDispA, finDispB] = await Promise.all([
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${dInsp3Id}/disposition`, {
        decision: 'PASS',
        acceptedQty: 12,
        reworkQty: 0,
        rejectedQty: 0,
      }),
      apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${dInsp3Id}/disposition`, {
        decision: 'PASS',
        acceptedQty: 12,
        reworkQty: 0,
        rejectedQty: 0,
      }),
    ]);
    assert.deepEqual([finDispA.status, finDispB.status].sort((a, b) => a - b), [200, 409]);

    // Direct SQL cannot inflate FG eligible_qty > final_inspection.accepted_qty (B.4/B.6)
    await assert.rejects(
      pool.query(
        `UPDATE qc_finished_goods_eligibility SET eligible_qty = 20 WHERE work_order_id = $1`,
        [dbWo.id],
      ),
      (err: unknown) => (err as { code?: string }).code === '23514',
    );
  });
});
