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
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
} from '../modules/document-sequences/documentSequence.service.js';

const { Pool } = pg;

const TEST_ORIGIN = 'http://localhost:5173';
const TEST_PASSWORD = 'Rollamo#Module10!2026';

interface IsolatedCtx {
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

let ctx: IsolatedCtx | null = null;
let orgId = '';
let partFgId = '';
let partSubId = '';
let partBoltId = '';
let rmId = '';
let rmSizeId = '';
let rmCfgId = '';
let lotOkId = '';
let adminSession: HttpSession;
let plannerSession: HttpSession;
let unauthorizedSession: HttpSession;
let createdPlanId = '';
let createdRun1Id = '';
let createdRun2Id = '';
let createdShortageId = '';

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
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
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

async function loginSession(baseUrl: string, email: string): Promise<HttpSession> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status}`);
  const cookies = parseSetCookies(res);
  const json = (await res.json()) as { data: { accessToken: string } };
  return {
    accessToken: json.data.accessToken,
    csrfCookie: cookies.rollamo_csrf!,
    refreshCookie: cookies.rollamo_rt!,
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
      Origin: TEST_ORIGIN,
      Authorization: `Bearer ${session.accessToken}`,
      'X-CSRF-Token': session.csrfCookie,
      Cookie: `rollamo_csrf=${encodeURIComponent(session.csrfCookie)}; rollamo_rt=${encodeURIComponent(session.refreshCookie)}`,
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
  return { status: res.status, json };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m10-pg-'));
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

  assert.ok(files.some((f) => f === '0035_phase10_mrp_module.sql'), 'migration 0035 must exist');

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
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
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

  const roleRows = await db
    .insert(schema.roles)
    .values(
      INITIAL_ROLES.map((r) => ({
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: true,
        isActive: true,
      })),
    )
    .onConflictDoNothing()
    .returning();

  const allPerms = await db.select().from(schema.permissions);
  const permIdByKey = new Map(allPerms.map((p) => [p.key, p.id]));
  for (const r of INITIAL_ROLES) {
    const roleRow = roleRows.find((x) => x.code === r.code);
    if (!roleRow) continue;
    const targetKeys =
      r.permissionKeys === '*' ? INITIAL_PERMISSIONS.map((p) => p.key) : r.permissionKeys;
    const links = targetKeys
      .map((k) => permIdByKey.get(k))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: roleRow.id, permissionId }));
    if (links.length > 0) {
      await db.insert(schema.rolePermissions).values(links).onConflictDoNothing();
    }
  }

  await db
    .insert(schema.documentSequences)
    .values(
      DEFAULT_DOCUMENT_SEQUENCES.map((d) => ({
        documentType: d.documentType,
        prefix: d.prefix,
        padding: d.padding,
        resetCycle: d.resetCycle,
        currentPeriod: computePeriodLabel(d.resetCycle, new Date()),
        nextNumber: 1,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: 'Rollamo Engineering Pvt Ltd',
      legalName: 'Rollamo Engineering Pvt Ltd',
      code: 'ROL-10',
      country: 'India',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();
  orgId = org!.id;

  const passwordHash = await argon2.hash(TEST_PASSWORD);
  const [adminUser, plannerUser, viewerUser] = await db
    .insert(schema.users)
    .values([
      { email: 'admin.m10@rollamo.in', passwordHash, status: 'ACTIVE' },
      { email: 'planner.m10@rollamo.in', passwordHash, status: 'ACTIVE' },
      { email: 'viewer.no.mrp@rollamo.in', passwordHash, status: 'ACTIVE' },
    ])
    .returning();

  const superRole = roleRows.find((r) => r.code === 'SUPER_ADMIN')!;
  const prodMgrRole = roleRows.find((r) => r.code === 'PRODUCTION_MANAGER')!;
  await db.insert(schema.userRoles).values([
    { userId: adminUser!.id, roleId: superRole.id },
    { userId: plannerUser!.id, roleId: prodMgrRole.id },
  ]);

  // Seed Item Master: FG -> SubAssembly -> Raw Material + Bolt
  const [fg, sub, bolt] = await db
    .insert(schema.parts)
    .values([
      {
        partNumber: 'DIE-FG-100',
        partDescription: 'Finished Die Assembly 100',
        itemType: 'FINISHED_GOOD',
        uom: 'NOS',
        isActive: true,
        createdBy: adminUser!.id,
      },
      {
        partNumber: 'SUB-PLT-200',
        partDescription: 'Machined Sub Plate 200',
        itemType: 'SUBASSEMBLY',
        uom: 'NOS',
        isActive: true,
        createdBy: adminUser!.id,
      },
      {
        partNumber: 'BLT-M10',
        partDescription: 'Socket Cap Bolt M10',
        itemType: 'BOUGHT_OUT',
        uom: 'NOS',
        isActive: true,
        createdBy: adminUser!.id,
      },
    ])
    .returning();
  partFgId = fg!.id;
  partSubId = sub!.id;
  partBoltId = bolt!.id;

  const [rm] = await db
    .insert(schema.rawMaterials)
    .values({
      materialNumber: 'RM-D2',
      materialGrade: 'D2 Tool Steel',
      isActive: true,
      createdBy: adminUser!.id,
    })
    .returning();
  rmId = rm!.id;

  const [rmSize] = await db
    .insert(schema.rawMaterialSizes)
    .values({
      rawMaterialId: rmId,
      sizeLabel: '50x100 Flat',
      normalizedSize: '50X100 FLAT',
      isActive: true,
    })
    .returning();
  rmSizeId = rmSize!.id;

  // Seed BOM FG -> Sub (2) + Bolt (4, 10% scrap) using deferred transaction activation
  const [bomFg] = await db
    .insert(schema.bomHeaders)
    .values({
      bomNumber: 'BOM-FG-100',
      parentPartId: partFgId,
      description: 'Die FG 100 BOM',
      isActive: true,
      createdBy: adminUser!.id,
    })
    .returning();
  const [revFg] = await db
    .insert(schema.bomRevisions)
    .values({
      bomId: bomFg!.id,
      revisionNumber: 1,
      status: 'DRAFT',
      effectiveFrom: '2026-01-01',
      createdBy: adminUser!.id,
    })
    .returning();
  await db.insert(schema.bomLines).values([
    {
      bomRevisionId: revFg!.id,
      lineNumber: 1,
      componentType: 'PART',
      componentPartId: partSubId,
      quantityPerParent: '2.0000',
      uom: 'NOS',
      scrapPct: '0.00',
      makeBuy: 'MAKE',
    },
    {
      bomRevisionId: revFg!.id,
      lineNumber: 2,
      componentType: 'PART',
      componentPartId: partBoltId,
      quantityPerParent: '4.0000',
      uom: 'NOS',
      scrapPct: '10.00',
      makeBuy: 'BUY',
    },
  ]);
  await db.transaction(async (tx) => {
    await tx
      .update(schema.bomRevisions)
      .set({ status: 'ACTIVE', activatedBy: adminUser!.id, activatedAt: new Date() })
      .where(eq(schema.bomRevisions.id, revFg!.id));
    await tx
      .update(schema.bomHeaders)
      .set({ activeRevisionId: revFg!.id })
      .where(eq(schema.bomHeaders.id, bomFg!.id));
  });

  // Seed BOM Sub -> D2 Steel (500 G per sub, 5% scrap)
  const [bomSub] = await db
    .insert(schema.bomHeaders)
    .values({
      bomNumber: 'BOM-SUB-200',
      parentPartId: partSubId,
      description: 'Sub Plate 200 BOM',
      isActive: true,
      createdBy: adminUser!.id,
    })
    .returning();
  const [revSub] = await db
    .insert(schema.bomRevisions)
    .values({
      bomId: bomSub!.id,
      revisionNumber: 1,
      status: 'DRAFT',
      effectiveFrom: '2026-01-01',
      createdBy: adminUser!.id,
    })
    .returning();
  await db.insert(schema.bomLines).values({
    bomRevisionId: revSub!.id,
    lineNumber: 1,
    componentType: 'RAW_MATERIAL_SIZE',
    rawMaterialId: rmId,
    rawMaterialSizeId: rmSizeId,
    quantityPerParent: '500.0000',
    uom: 'G',
    scrapPct: '5.00',
    makeBuy: 'BUY',
  });
  await db.transaction(async (tx) => {
    await tx
      .update(schema.bomRevisions)
      .set({ status: 'ACTIVE', activatedBy: adminUser!.id, activatedAt: new Date() })
      .where(eq(schema.bomRevisions.id, revSub!.id));
    await tx
      .update(schema.bomHeaders)
      .set({ activeRevisionId: revSub!.id })
      .where(eq(schema.bomHeaders.id, bomSub!.id));
  });

  // Seed minimal Routing + Work Order (10 NOS FG) for active MRP demand
  const [routingHdr] = await db
    .insert(schema.routingHeaders)
    .values({
      organizationId: orgId,
      routingCode: 'RT-M10-001',
      routingName: 'Die FG 100 Routing',
      partId: partFgId,
      isActive: true,
      createdBy: adminUser!.id,
    })
    .returning();
  const [routingRev] = await db
    .insert(schema.routingRevisions)
    .values({
      organizationId: orgId,
      routingId: routingHdr!.id,
      revisionNumber: 1,
      status: 'DRAFT',
      createdBy: adminUser!.id,
    })
    .returning();

  await db.insert(schema.productionWorkOrders).values({
    organizationId: orgId,
    workOrderNumber: 'WO-M10-001',
    sourceType: 'STOCK_REPLENISHMENT',
    partId: partFgId,
    bomRevisionId: revFg!.id,
    routingId: routingHdr!.id,
    routingRevisionId: routingRev!.id,
    routingCodeSnapshot: 'RT-M10-001',
    routingRevisionNumberSnapshot: 1,
    partNumberSnapshot: 'DIE-FG-100',
    partNameSnapshot: 'Finished Die Assembly 100',
    uom: 'NOS',
    plannedQty: '10.000',
    status: 'RELEASED',
    plannedDueDate: '2027-01-15',
    createdBy: adminUser!.id,
  });

  // Boot Express app pointing at isolated PG
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.API_PREFIX = '/api/v1';
  process.env.UPLOAD_DIR = path.join(baseTempDir, 'uploads');
  process.env.STORAGE_TYPE = 'local';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.NODE_ENV = 'test';

  const dbMod = await import('../database/index.js');
  const { createApp } = await import('../app.js');
  const app = createApp();
  const appPort = await findFreeLoopbackPort();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(appPort, '127.0.0.1', resolve));

  ctx = {
    baseTempDir,
    pgDir,
    pool,
    db,
    server,
    closeAppPool: () => dbMod.closeDatabasePool(),
    baseUrl: `http://127.0.0.1:${appPort}`,
  };

  adminSession = await loginSession(ctx.baseUrl, 'admin.m10@rollamo.in');
  plannerSession = await loginSession(ctx.baseUrl, 'planner.m10@rollamo.in');
  unauthorizedSession = await loginSession(ctx.baseUrl, 'viewer.no.mrp@rollamo.in');

  // Seed Inventory item config + 4 KG accepted lot via real Inventory APIs
  const cfgRes = await apiJson(ctx.baseUrl, adminSession, 'POST', '/api/v1/inventory/items', {
    itemKind: 'RAW_MATERIAL_SIZE',
    rawMaterialId: rmId,
    rawMaterialSizeId: rmSizeId,
    baseUom: 'KG',
    allowFractionalQty: true,
    safetyStockQty: '2.0000',
  });
  assert.equal(cfgRes.status, 201, JSON.stringify(cfgRes.json));
  rmCfgId = cfgRes.json.data.id as string;

  const rcptRes = await apiJson(ctx.baseUrl, adminSession, 'POST', '/api/v1/inventory/receipts', {
    receiptType: 'MANUAL_RECEIPT',
    sourceReference: 'GRN-M10-001',
    lines: [
      {
        itemConfigId: rmCfgId,
        stockStage: 'RAW_MATERIAL',
        enteredQty: '4',
        unitCostInr: '450.0000',
        requiresQc: false,
      },
    ],
  });
  assert.equal(rcptRes.status, 201, JSON.stringify(rcptRes.json));
  lotOkId = rcptRes.json.data.lots[0].id as string;
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool().catch(() => {});
  await ctx.pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore stop failure during teardown
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 10 MRP — PostgreSQL Runtime & API Integration', () => {
  it('denies unauthorized users without MRP permissions (403)', async () => {
    const res = await apiJson(ctx!.baseUrl, unauthorizedSession, 'GET', '/api/v1/mrp/plans');
    assert.equal(res.status, 403);
  });

  it('executes MRP plan with multi-level BOM explosion, idempotency, and zero inventory mutation', async () => {
    const ledgerBefore = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM inventory_stock_ledger WHERE organization_id = ${orgId}`,
    );
    const ledgerBeforeCnt = (ledgerBefore.rows[0] as any).cnt;

    const idemKey = `mrp-m10-${Date.now()}`;
    const res = await apiJson(ctx!.baseUrl, plannerSession, 'POST', '/api/v1/mrp/plans', {
      planName: 'Q1 2027 Die Tooling MRP',
      includeActiveWorkOrders: true,
      includeSafetyStock: true,
      maxBomDepth: 20,
      idempotencyKey: idemKey,
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const data = res.json.data;
    createdPlanId = data.plan.id;
    createdRun1Id = data.run.id;
    assert.match(data.plan.planNumber, /^MRP-/);

    const woDemand = data.demands.find((d: any) => d.sourceType === 'WORK_ORDER');
    assert.ok(woDemand);
    assert.equal(woDemand.netDemandQty, '10.0000');

    // Steel: 10 FG * 2 SUB * 500G * 1.05 = 10.5000 KG; eligible = 4.0000 KG -> shortage = 6.5000 KG, rec = 8.5000 KG (+2 safety stock)
    const steelReq = data.requirements.find((r: any) => r.itemKey === `RMS:${rmSizeId}`);
    assert.ok(steelReq);
    assert.equal(steelReq.grossRequirementQty, '10.5000');
    assert.equal(steelReq.eligibleAvailableQty, '4.0000');
    assert.equal(steelReq.shortageQty, '6.5000');
    assert.equal(
      steelReq.recommendedProcurementQty,
      '8.5000',
      `Unexpected steelReq: ${JSON.stringify(steelReq)}`,
    );

    const steelShortage = data.shortages.find((s: any) => s.itemKey === `RMS:${rmSizeId}`);
    assert.ok(steelShortage);
    createdShortageId = steelShortage.id;
    assert.equal(steelShortage.materialRequestIntegrationStatus, 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED');

    // Idempotency replay returns 200 and same run id
    const replay = await apiJson(ctx!.baseUrl, plannerSession, 'POST', '/api/v1/mrp/plans', {
      planName: 'Q1 2027 Die Tooling MRP',
      idempotencyKey: idemKey,
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json.data.run.id, createdRun1Id);

    // Zero stock mutation check
    const [lotAfter] = await ctx!.db
      .select()
      .from(schema.inventoryLots)
      .where(eq(schema.inventoryLots.id, lotOkId));
    assert.equal(lotAfter!.availableQty, '4.0000');
    const ledgerAfter = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM inventory_stock_ledger WHERE organization_id = ${orgId}`,
    );
    assert.equal((ledgerAfter.rows[0] as any).cnt, ledgerBeforeCnt);
  });

  it('recalculates plan, preserves Run 1 immutability via DB trigger, and compares runs', async () => {
    const recalc = await apiJson(
      ctx!.baseUrl,
      plannerSession,
      'POST',
      `/api/v1/mrp/plans/${createdPlanId}/recalculate`,
      {
        includeSafetyStock: false,
        reason: 'Recalculate without safety stock',
      },
    );
    assert.equal(recalc.status, 201, JSON.stringify(recalc.json));
    createdRun2Id = recalc.json.data.run.id;
    assert.notEqual(createdRun2Id, createdRun1Id);
    assert.equal(recalc.json.data.run.runNumber, 2);

    const compare = await apiJson(
      ctx!.baseUrl,
      plannerSession,
      'GET',
      `/api/v1/mrp/plans/${createdPlanId}/compare?fromRunId=${createdRun1Id}&toRunId=${createdRun2Id}`,
    );
    assert.equal(compare.status, 200);
    assert.equal(compare.json.data.fromRunNumber, 1);
    assert.equal(compare.json.data.toRunNumber, 2);

    // Append-only trigger rejects direct SQL UPDATE on historical run
    await assert.rejects(
      async () => {
        await ctx!.pool.query(
          `UPDATE mrp_plan_runs SET recalculation_reason = 'TAMPERED' WHERE id = $1`,
          [createdRun1Id],
        );
      },
      /append-only|immutable/i,
    );
  });

  it('acknowledges shortage workflow status while trigger blocks quantity tampering', async () => {
    const ack = await apiJson(
      ctx!.baseUrl,
      plannerSession,
      'POST',
      `/api/v1/mrp/shortages/${createdShortageId}/acknowledge`,
      { notes: 'Reviewed with purchase team for manual RFQ' },
    );
    assert.equal(ack.status, 200);
    assert.equal(ack.json.data.status, 'ACKNOWLEDGED');

    // Direct SQL tamper of shortage_qty must be rejected by trigger
    await assert.rejects(
      async () => {
        await ctx!.pool.query(`UPDATE mrp_shortages SET shortage_qty = 0 WHERE id = $1`, [
          createdShortageId,
        ]);
      },
      /immutable|cannot modify/i,
    );

    // M10-06 regression: re-acknowledging an already acknowledged shortage must return 409
    const reAck = await apiJson(
      ctx!.baseUrl,
      plannerSession,
      'POST',
      `/api/v1/mrp/shortages/${createdShortageId}/acknowledge`,
      { notes: 'Duplicate acknowledgement should be rejected' },
    );
    assert.equal(reAck.status, 409);

    // M10-05 regression: verify FK constraints exist on mrp_plans.latest_run_id & mrp_plan_runs.previous_run_id
    const fkCheck = await ctx!.pool.query(
      `SELECT conname FROM pg_constraint WHERE conname IN ('mrp_plans_latest_run_fk', 'mrp_plan_runs_previous_run_fk') ORDER BY conname`,
    );
    assert.deepEqual(
      fkCheck.rows.map((r: { conname: string }) => r.conname),
      ['mrp_plan_runs_previous_run_fk', 'mrp_plans_latest_run_fk'],
    );
  });
});
