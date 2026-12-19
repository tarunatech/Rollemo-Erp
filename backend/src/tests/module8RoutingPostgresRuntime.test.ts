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
    const { db, baseUrl, baseTempDir } = ctx;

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

    // 16. Non-QC Intermediate Operation Passthrough Routing (3 Ops: Op10 QC -> Op20 no-QC -> Op30 QC)
    const passthroughCreate = await apiJson(baseUrl, pm1Session, 'POST', '/api/v1/routings', {
      routingName: 'Collar 3-Op Passthrough',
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
          operationName: 'Vibro Deburr (No QC Gate)',
          machineCategoryId: catMilling.id,
          dependsOnOperationSequence: 10,
          isQcRequired: false,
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
    assert.equal(passthroughCreate.status, 201);
    const passRouting = passthroughCreate.json.data.routing;
    const passRev = passthroughCreate.json.data.selectedRevision;
    await apiJson(baseUrl, pm1Session, 'POST', `/api/v1/routings/${passRouting.id}/revisions/${passRev.id}/submit`, {});
    await apiJson(baseUrl, pm2Session, 'POST', `/api/v1/routings/${passRouting.id}/revisions/${passRev.id}/approve`, {
      activateImmediately: true,
    });

    const passWoRes = await apiJson(
      baseUrl,
      pm1Session,
      'POST',
      `/api/v1/routings/${passRouting.id}/instantiate-production`,
      { plannedQty: 50, lotNumber: 'LOT-PASS-50' },
    );
    assert.equal(passWoRes.status, 201);
    const pWo = passWoRes.json.data.workOrder;
    const [pp1, pp2, pp3] = passWoRes.json.data.phases;
    assert.equal(pp2.isQcRequired, false);

    // Complete Op 10 -> Pass QC (50 units) -> Releases Op 20 with 50.000
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/start`, {});
    const pp1Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp1.id}/stages/${pp1.stages[0].id}/complete`, { outputGoodQty: 50, operatorScrapQty: 0 });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp1Comp.json.data.inspection.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 50.0, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, qcSession, 'POST', `/api/v1/quality/inspections/${pp1Comp.json.data.inspection.id}/submit`, {});
    await apiJson(baseUrl, superSession, 'POST', `/api/v1/quality/inspections/${pp1Comp.json.data.inspection.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 50,
      reworkQty: 0,
      rejectedQty: 0,
    });

    // Op 20 (isQcRequired: false) completes -> automatically releases Op 30 without handover!
    await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/start`, {});
    const pp2Comp = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp2.id}/stages/${pp2.stages[0].id}/complete`, { outputGoodQty: 50, operatorScrapQty: 0 });
    assert.equal(pp2Comp.status, 200);
    assert.equal(pp2Comp.json.data.handover, null, 'Non-QC operation must not create a QC handover');
    assert.equal(pp2Comp.json.data.inspection, null);

    // Op 30 can now start immediately!
    const pp3Start = await apiJson(baseUrl, opSession, 'POST', `/api/v1/quality/work-orders/${pWo.id}/phases/${pp3.id}/stages/${pp3.stages[0].id}/start`, {});
    assert.equal(pp3Start.status, 200, 'Op 30 must be released immediately after non-QC Op 20 completes');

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
  });
});
