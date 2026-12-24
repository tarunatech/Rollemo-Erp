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
import { DEFAULT_DOCUMENT_SEQUENCES, computePeriodLabel } from '../modules/document-sequences/documentSequence.service.js';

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
const TEST_PASSWORD = 'Rollamo#Module13!2026';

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
  return { status: res.status, json };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m13-pg-'));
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

  assert.ok(files.some((f) => f === '0032_phase13_inventory_fifo.sql'));
  assert.ok(files.some((f) => f === '0033_phase13_inventory_triggers_and_integrity.sql'));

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

  const now = new Date();
  await db
    .insert(schema.documentSequences)
    .values(
      DEFAULT_DOCUMENT_SEQUENCES.map((d) => ({
        documentType: d.documentType,
        prefix: d.prefix,
        padding: d.padding,
        resetCycle: d.resetCycle,
        currentPeriod: computePeriodLabel(d.resetCycle, now),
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

describe('Module 13 Inventory & FIFO End-to-End PostgreSQL Runtime', () => {
  it('enforces FIFO ordering, UOM conversions, reversals, QC/expiry separation, concurrency locks, DB triggers, Production/Quality integrations, RBAC valuation masking & Reports', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;

    // 1. Seed Organization, Users, Roles, Vendors, Raw Materials, Parts, BOM, Work Order, Quality Inspection, FG Eligibility
    const [org, otherOrg] = await db
      .insert(schema.organizations)
      .values([
        {
          name: 'Rollamo Die & Tool Pvt. Ltd.',
          legalName: 'Rollamo Die & Tool Pvt. Ltd.',
          code: 'ROL-13',
          timezone: 'Asia/Kolkata',
          isActive: true,
        },
        {
          name: 'Isolated Second Tenant',
          legalName: 'Tenant 2',
          code: 'ROL-T2',
          timezone: 'Asia/Kolkata',
          isActive: true,
        },
      ])
      .returning();

    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [superUser, storeUser, prodUser, qcUser, opUser] = await db
      .insert(schema.users)
      .values([
        { email: 'super.m13@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'store.m13@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'pm.m13@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'qc.m13@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'op.m13@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
      ])
      .returning();

    const roleRows = await db.select().from(schema.roles);
    const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));
    await db.insert(schema.userRoles).values([
      { userId: superUser.id, roleId: roleMap.get('SUPER_ADMIN')! },
      { userId: storeUser.id, roleId: roleMap.get('STORE_MANAGER')! },
      { userId: prodUser.id, roleId: roleMap.get('PRODUCTION_MANAGER')! },
      { userId: qcUser.id, roleId: roleMap.get('QUALITY_HEAD')! },
      { userId: opUser.id, roleId: roleMap.get('OPERATOR')! },
    ]);

    const superSess = await loginSession(baseUrl, 'super.m13@rollamo.test', TEST_PASSWORD);
    const storeSess = await loginSession(baseUrl, 'store.m13@rollamo.test', TEST_PASSWORD);
    const pmSess = await loginSession(baseUrl, 'pm.m13@rollamo.test', TEST_PASSWORD);
    const qcSess = await loginSession(baseUrl, 'qc.m13@rollamo.test', TEST_PASSWORD);
    const opSess = await loginSession(baseUrl, 'op.m13@rollamo.test', TEST_PASSWORD);

    const [vCat] = await db
      .insert(schema.vendorCategories)
      .values({ code: 'RAW_SUPPLIER', name: 'Raw Material Supplier' })
      .returning();
    const [vendor] = await db
      .insert(schema.vendors)
      .values({
        vendorCode: 'VND-M13-01',
        legalName: 'Apex Alloys Pvt Ltd',
        displayName: 'Apex Alloys',
        categoryId: vCat.id,
        status: 'ACTIVE',
      })
      .returning();

    const [rm] = await db
      .insert(schema.rawMaterials)
      .values({ materialGrade: 'SS-316L', materialNumber: 'RM-316L' })
      .returning();
    const [rmSize] = await db
      .insert(schema.rawMaterialSizes)
      .values({ rawMaterialId: rm.id, sizeLabel: '25MM BAR', normalizedSize: '25MM BAR' })
      .returning();

    const [fgPart, compPart] = await db
      .insert(schema.parts)
      .values([
        { partNumber: 'ROL-M13-FG', partDescription: 'Precision Valve Body', itemType: 'FINISHED_GOOD', uom: 'NOS' },
        { partNumber: 'ROL-M13-BUSH', partDescription: 'Brass Bush Bought Out', itemType: 'BOUGHT_OUT', uom: 'NOS' },
      ])
      .returning();

    // 2. Configure Inventory Items & UOM Conversion
    const cfgRmRes = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/items', {
      itemKind: 'RAW_MATERIAL_SIZE',
      rawMaterialId: rm.id,
      rawMaterialSizeId: rmSize.id,
      baseUom: 'KG',
      allowFractionalQty: true,
      reorderPointQty: '15.0000',
    });
    assert.equal(cfgRmRes.status, 201);
    const rmCfgId = cfgRmRes.json.data.id as string;

    const cfgPartRes = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/items', {
      itemKind: 'PART',
      partId: compPart.id,
      allowFractionalQty: false,
      requiresQcOnReceipt: true,
    });
    assert.equal(cfgPartRes.status, 201);
    const bushCfgId = cfgPartRes.json.data.id as string;

    const cfgFgRes = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/items', {
      itemKind: 'PART',
      partId: fgPart.id,
      allowFractionalQty: false,
    });
    assert.equal(cfgFgRes.status, 201);
    const fgCfgId = cfgFgRes.json.data.id as string;

    // Duplicate item config rejected (409)
    const dupCfg = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/items', {
      itemKind: 'PART',
      partId: fgPart.id,
    });
    assert.equal(dupCfg.status, 409);

    // Add UOM conversion 1 BAR = 24.500000 KG
    const convRes = await apiJson(
      baseUrl,
      storeSess,
      'POST',
      `/api/v1/inventory/items/${rmCfgId}/uom-conversions`,
      { fromUom: 'BAR', toBaseFactor: '24.500000' },
    );
    assert.equal(convRes.status, 201);
    const barConvId = convRes.json.data.id as string;

    // 3. Receipts: Receive Lot 1 (BAR->KG = 73.5 KG @ ₹120/KG) & Lot 2 with equal timestamp FIFO tie-break
    const tSame = '2026-12-01T10:00:00.000Z';
    const rcpt1 = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'PURCHASE_GRN_REF',
      vendorId: vendor.id,
      sourceReference: 'GRN-001',
      receivedAt: tSame,
      idempotencyKey: 'rcpt-idem-001',
      lines: [
        {
          itemConfigId: rmCfgId,
          stockStage: 'RAW_MATERIAL',
          enteredUom: 'BAR',
          enteredQty: '3',
          unitCostInr: '2940.0000',
          heatNumber: 'HEAT-A',
        },
      ],
    });
    assert.equal(rcpt1.status, 201);
    const lot1Id = rcpt1.json.data.lots[0].id as string;
    assert.equal(rcpt1.json.data.lots[0].availableQty, '73.5000');
    assert.equal(rcpt1.json.data.lots[0].unitCostInr, '120.0000');

    // Concurrent idempotent replay test
    const [idem1, idem2] = await Promise.all([
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
        receiptType: 'PURCHASE_GRN_REF',
        vendorId: vendor.id,
        receivedAt: tSame,
        idempotencyKey: 'rcpt-idem-001',
        lines: [{ itemConfigId: rmCfgId, stockStage: 'RAW_MATERIAL', enteredQty: '3' }],
      }),
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
        receiptType: 'PURCHASE_GRN_REF',
        vendorId: vendor.id,
        receivedAt: tSame,
        idempotencyKey: 'rcpt-idem-001',
        lines: [{ itemConfigId: rmCfgId, stockStage: 'RAW_MATERIAL', enteredQty: '3' }],
      }),
    ]);
    assert.equal(idem1.status, 200);
    assert.equal(idem2.status, 200);
    assert.equal(idem1.json.data.receipt.id, rcpt1.json.data.receipt.id);

    // Used UOM conversion & base_uom immutability enforced by DB trigger!
    await assert.rejects(
      () =>
        pool.query(
          `UPDATE inventory_item_configs SET base_uom = 'NOS' WHERE id = $1`,
          [rmCfgId],
        ),
      /immutable/,
    );
    await assert.rejects(
      () =>
        pool.query(
          `UPDATE inventory_uom_conversions SET to_base_factor = 10.000000 WHERE id = $1`,
          [barConvId],
        ),
      /referenced by historical receipts/,
    );

    // Post Lot 2 with exact same receivedAt -> must sort AFTER Lot 1 by created_at / id
    const rcpt2 = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'MANUAL_RECEIPT',
      vendorId: vendor.id,
      receivedAt: tSame,
      lines: [
        {
          itemConfigId: rmCfgId,
          stockStage: 'RAW_MATERIAL',
          enteredQty: '26.5000',
          unitCostInr: '150.0000',
          heatNumber: 'HEAT-B',
        },
      ],
    });
    assert.equal(rcpt2.status, 201);
    const lot2Id = rcpt2.json.data.lots[0].id as string;

    // 4. BOM + Work Order + /material-requirements + Reservation & FIFO Issue
    const nowDt = new Date();
    const { bomRev, rtgHdr, rtgRev } = await db.transaction(async (tx) => {
      const [hdr] = await tx
        .insert(schema.bomHeaders)
        .values({ bomNumber: 'BOM-M13-01', parentPartId: fgPart.id, isActive: true, createdBy: superUser.id, updatedBy: superUser.id })
        .returning();
      const [rev] = await tx
        .insert(schema.bomRevisions)
        .values({
          bomId: hdr.id,
          revisionNumber: 1,
          status: 'DRAFT',
          createdBy: superUser.id,
          updatedBy: superUser.id,
        })
        .returning();
      await tx.insert(schema.bomLines).values([
        {
          bomRevisionId: rev.id,
          lineNumber: 1,
          componentType: 'RAW_MATERIAL_SIZE',
          rawMaterialId: rm.id,
          rawMaterialSizeId: rmSize.id,
          quantityPerParent: '8.0000',
          uom: 'KG',
          scrapPct: '0.0000',
          makeBuy: 'BUY',
          createdBy: superUser.id,
          updatedBy: superUser.id,
        },
      ]);
      await tx
        .update(schema.bomRevisions)
        .set({
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          activatedBy: superUser.id,
          activatedAt: nowDt,
        })
        .where(eq(schema.bomRevisions.id, rev.id));
      await tx.update(schema.bomHeaders).set({ activeRevisionId: rev.id }).where(eq(schema.bomHeaders.id, hdr.id));
      const [rHdr] = await tx
        .insert(schema.routingHeaders)
        .values({ organizationId: org.id, routingCode: 'RTG-M13-01', partId: fgPart.id, routingName: 'M13 Routing', createdBy: superUser.id, updatedBy: superUser.id })
        .returning();
      const [rRev] = await tx
        .insert(schema.routingRevisions)
        .values({
          organizationId: org.id,
          routingId: rHdr.id,
          bomRevisionId: rev.id,
          revisionNumber: 1,
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          approvedBy: superUser.id,
          approvedAt: nowDt,
          activatedBy: superUser.id,
          activatedAt: nowDt,
          createdBy: superUser.id,
          updatedBy: superUser.id,
        })
        .returning();
      await tx.update(schema.routingHeaders).set({ activeRevisionId: rRev.id }).where(eq(schema.routingHeaders.id, rHdr.id));
      return { bomRev: rev, rtgHdr: rHdr, rtgRev: rRev };
    });
    const [wo] = await db
      .insert(schema.productionWorkOrders)
      .values({
        organizationId: org.id,
        workOrderNumber: 'WO-2026-990001',
        sourceType: 'STOCK_REPLENISHMENT',
        partId: fgPart.id,
        partNumberSnapshot: fgPart.partNumber,
        partNameSnapshot: fgPart.partDescription,
        routingId: rtgHdr.id,
        routingRevisionId: rtgRev.id,
        bomRevisionId: bomRev.id,
        routingCodeSnapshot: 'RTG-M13-01',
        routingRevisionNumberSnapshot: 1,
        plannedQty: '10.000',
        uom: 'NOS',
        status: 'RELEASED',
        createdBy: superUser.id,
        updatedBy: superUser.id,
      })
      .returning();

    const matReqRes = await apiJson(
      baseUrl,
      pmSess,
      'GET',
      `/api/v1/inventory/work-orders/${wo.id}/material-requirements`,
    );
    assert.equal(matReqRes.status, 200);
    assert.equal(matReqRes.json.data.requirements[0].requiredQty, '80.0000');

    // Reserve 20 KG from Lot 1 (Lot 1 goes from 73.5 avail -> 53.5 avail, 20 reserved)
    const res1 = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/inventory/reservations', {
      itemConfigId: rmCfgId,
      sourceType: 'WORK_ORDER',
      workOrderId: wo.id,
      requestedQty: '20.0000',
    });
    assert.equal(res1.status, 201);
    const res1Id = res1.json.data.reservation.id as string;

    // Issue 70 KG via WO FIFO (should consume remaining 53.5 from Lot 1 @ 120 + 16.5 from Lot 2 @ 150!)
    // Also verify Production Manager sees NULL costs (no inventory.valuation.read)!
    const iss1 = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/inventory/issues', {
      itemConfigId: rmCfgId,
      issueType: 'WORK_ORDER_ISSUE',
      workOrderId: wo.id,
      requestedQty: '70.0000',
      reason: 'FIFO multi-lot draw for WO-990001',
    });
    assert.equal(iss1.status, 201);
    assert.equal(iss1.json.data.issue.totalCostInr, null, 'PM without valuation permission must see null cost');
    assert.equal(iss1.json.data.allocations.length, 2);
    assert.equal(iss1.json.data.allocations[0].lotId, lot1Id);
    assert.equal(iss1.json.data.allocations[0].issuedQty, '53.5000');
    assert.equal(iss1.json.data.allocations[1].lotId, lot2Id);
    assert.equal(iss1.json.data.allocations[1].issuedQty, '16.5000');

    // Concurrent issue race on Lot 2's remaining 10 KG available: two 7 KG requests -> 1 succeeds, 1 conflicts (409)!
    const [race1, race2] = await Promise.all([
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/issues', {
        itemConfigId: rmCfgId,
        issueType: 'FIFO_GENERAL',
        requestedQty: '7.0000',
        reason: 'Concurrent race A',
      }),
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/issues', {
        itemConfigId: rmCfgId,
        issueType: 'FIFO_GENERAL',
        requestedQty: '7.0000',
        reason: 'Concurrent race B',
      }),
    ]);
    const statuses = [race1.status, race2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // 5. Partial rounding reversal + Shop-floor return + Return reversal bounds
    // Issue 3 NOS of bush? First test incoming QC disposition on Bush!
    const rcptBush = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'MANUAL_RECEIPT',
      vendorId: vendor.id,
      lines: [
        {
          itemConfigId: bushCfgId,
          stockStage: 'BOUGHT_OUT',
          enteredQty: '10',
          extendedCostInr: '100.0000',
          requiresQc: true,
        },
      ],
    });
    assert.equal(rcptBush.status, 201);
    const bushLotId = rcptBush.json.data.lots[0].id as string;
    const bushRcptId = rcptBush.json.data.receipt.id as string;
    assert.equal(rcptBush.json.data.lots[0].qualityStatus, 'PENDING_QC');

    const [insp] = await db
      .insert(schema.qualityInspections)
      .values({
        organizationId: org.id,
        inspectionNumber: 'QIN-M13-001',
        inspectionType: 'INCOMING_RAW_MATERIAL',
        checkpointType: 'INCOMING_RAW_MATERIAL',
        partId: compPart.id,
        vendorId: vendor.id,
        inspectedQty: '7.000',
        inspectorUserId: qcUser.id,
        status: 'IN_PROGRESS',
      })
      .returning();

    await db
      .update(schema.qualityInspections)
      .set({
        status: 'SUBMITTED',
        submittedByUserId: qcUser.id,
        submittedAt: new Date(),
      })
      .where(eq(schema.qualityInspections.id, insp.id));

    await db
      .update(schema.qualityInspections)
      .set({
        status: 'PASSED',
        acceptedQty: '7.000',
        rejectedQty: '0.000',
        reworkQty: '0.000',
        approvedByUserId: superUser.id,
        approvedAt: new Date(),
      })
      .where(eq(schema.qualityInspections.id, insp.id));

    // Partial accept 7 / 3 remaining quarantined
    const qcDisp = await apiJson(baseUrl, qcSess, 'POST', `/api/v1/inventory/lots/${bushLotId}/qc-disposition`, {
      actionType: 'INITIAL_INSPECTION_DISPOSITION',
      qualityInspectionId: insp.id,
      acceptedQty: '7.0000',
      quarantinedQty: '3.0000',
      rejectedQty: '0.0000',
      reason: 'Incoming 7 passed, 3 held for check',
    });
    assert.equal(qcDisp.status, 200);
    assert.equal(qcDisp.json.data.lot.qualityStatus, 'PARTIALLY_ACCEPTED');

    // Duplicate initial QC disposition for same (org, insp, lot) rejected by DB unique index!
    const dupQc = await apiJson(baseUrl, qcSess, 'POST', `/api/v1/inventory/lots/${bushLotId}/qc-disposition`, {
      actionType: 'INITIAL_INSPECTION_DISPOSITION',
      qualityInspectionId: insp.id,
      acceptedQty: '1.0000',
      quarantinedQty: '0.0000',
      rejectedQty: '0.0000',
    });
    assert.equal(dupQc.status, 409);

    // Issue 3 NOS of bush (100/10 = ₹10.0000 each -> let's test ₹100/3 exact residual or issue 3 then partial reverse)
    const bushIss = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/issues', {
      itemConfigId: bushCfgId,
      issueType: 'FIFO_GENERAL',
      requestedQty: '3',
      reason: 'Bush issue for return & reversal concurrency',
    });
    assert.equal(bushIss.status, 201);
    const bushIssId = bushIss.json.data.issue.id as string;

    // Concurrent reverse 2 + shop-floor return 2 on 3-unit issue -> 1 succeeds, 1 conflicts (rev+ret <= issued)
    const [revRace, retRace] = await Promise.all([
      apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/issues/${bushIssId}/reverse`, {
        reverseQty: '2',
        reason: 'Concurrent rev',
      }),
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/returns', {
        issueId: bushIssId,
        returnQty: '2',
        reason: 'Concurrent ret',
      }),
    ]);
    assert.deepEqual([revRace.status, retRace.status].sort(), [201, 409]);

    // 6. Expiry Hold + Expired Consumed Stock Return + Return Reversal Depletion Edge Case (Section 4.2)!
    const pastDate = '2026-12-01';
    const rcptExp = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'MANUAL_RECEIPT',
      lines: [
        {
          itemConfigId: fgCfgId,
          stockStage: 'FINISHED_GOOD',
          enteredQty: '5',
          unitCostInr: '500.0000',
          expiryDate: '2099-01-01',
        },
      ],
    });
    assert.equal(rcptExp.status, 201);
    const expLotId = rcptExp.json.data.lots[0].id as string;

    // Issue all 5 units while valid (consumed = 5)
    const issFg = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/issues', {
      itemConfigId: fgCfgId,
      issueType: 'FIFO_GENERAL',
      requestedQty: '5',
      reason: 'Issue before expiry test',
    });
    assert.equal(issFg.status, 201);
    const issFgId = issFg.json.data.issue.id as string;

    // Simulate clock passing expiry date cleanly in DB (only updating lot expiry_date on test lot)
    await db
      .update(schema.inventoryLots)
      .set({ expiryDate: pastDate })
      .where(eq(schema.inventoryLots.id, expLotId));

    // Return 2 expired units from shop floor -> MUST route to QUARANTINED and set hasExpiryHold=true!
    const retExp = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/returns', {
      issueId: issFgId,
      returnQty: '2',
      reason: 'Expired stock returned from shop floor',
    });
    assert.equal(retExp.status, 201);
    const retExpId = retExp.json.data.returnDoc.id as string;

    const lotAfterExpRet = await apiJson(baseUrl, storeSess, 'GET', `/api/v1/inventory/lots/${expLotId}`);
    assert.equal(lotAfterExpRet.json.data.lot.availableQty, '0.0000');
    assert.equal(lotAfterExpRet.json.data.lot.quarantinedQty, '2.0000');
    assert.equal(lotAfterExpRet.json.data.lot.hasExpiryHold, true);
    assert.equal(lotAfterExpRet.json.data.lot.qualityStatus, 'QUARANTINED');

    // Now return-reverse those 2 units -> quarantined_qty drops to 0.0000, AND lot MUST retain hasExpiryHold=true cleanly without violating inv_lots_qc_status_chk!
    const revRetExp = await apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/returns/${retExpId}/reverse`, {
      reason: 'Reverse expired return back to consumed',
    });
    assert.equal(revRetExp.status, 201);
    const lotAfterDepletedRev = await apiJson(baseUrl, storeSess, 'GET', `/api/v1/inventory/lots/${expLotId}`);
    assert.equal(lotAfterDepletedRev.json.data.lot.quarantinedQty, '0.0000');
    assert.equal(lotAfterDepletedRev.json.data.lot.hasExpiryHold, true);
    assert.equal(lotAfterDepletedRev.json.data.lot.qualityStatus, 'QUARANTINED');

    // 7. DB Trigger Guards: Append-only ledger & cross-tenant isolation
    const ledgerRes = await apiJson(baseUrl, storeSess, 'GET', '/api/v1/inventory/ledger');
    assert.equal(ledgerRes.status, 200);
    assert.ok(ledgerRes.json.data.length > 0);
    const firstLedgerId = ledgerRes.json.data[0].id as string;

    await assert.rejects(
      () => pool.query(`UPDATE inventory_stock_ledger SET qty_delta = 999 WHERE id = $1`, [firstLedgerId]),
      /append-only/,
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM inventory_stock_ledger WHERE id = $1`, [firstLedgerId]),
      /append-only/,
    );
    // Cross-organization FK rejected by PG composite FK!
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO inventory_reservations (organization_id, reservation_number, item_config_id, source_type, status, uom, requested_qty, reserved_qty, created_by)
           VALUES ($1, 'IRV-BAD-01', $2, 'MANUAL', 'ACTIVE', 'KG', 1, 1, $3)`,
          [otherOrg.id, rmCfgId, storeUser.id],
        ),
      /violates foreign key constraint/,
    );

    // 8. Adjustments & non-self-reversal + reservation release
    const adjRes = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/adjustments', {
      itemConfigId: fgCfgId,
      lotId: expLotId,
      adjustmentType: 'INCREASE',
      qty: '1',
      reasonCode: 'RECOUNT',
      reasonNotes: 'Recount found 1 expired unit in cage',
    });
    assert.equal(adjRes.status, 201);
    const adjId = adjRes.json.data.adjustment.id as string;

    // Store user cannot self-reverse own adjustment; Super Admin can reverse!
    const selfRev = await apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/adjustments/${adjId}/reverse`, {
      reason: 'Self reversal attempt',
    });
    assert.equal(selfRev.status, 403);
    const superRev = await apiJson(baseUrl, superSess, 'POST', `/api/v1/inventory/adjustments/${adjId}/reverse`, {
      reason: 'Super Admin verified reversal',
    });
    assert.equal(superRev.status, 200);

    // Release open reservation 1
    const relRes = await apiJson(baseUrl, pmSess, 'POST', `/api/v1/inventory/reservations/${res1Id}/release`, {
      reason: 'Partial WO cancellation release',
    });
    assert.equal(relRes.status, 200);

    // Supplier Return from remaining Bush quarantined 3
    const srRes = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/supplier-returns', {
      vendorId: vendor.id,
      receiptId: bushRcptId,
      reason: 'Return 3 quarantined bushes to supplier',
      lines: [{ lotId: bushLotId, sourceBucket: 'QUARANTINED', returnQty: '3' }],
    });
    assert.equal(srRes.status, 201);

    // 9. RBAC & Valuation Restrictions + Module 25 Reports (16) & Module 1 Dashboard
    assert.equal((await apiJson(baseUrl, opSess, 'POST', '/api/v1/inventory/items', { itemKind: 'PART', partId: fgPart.id })).status, 403);
    assert.equal((await apiJson(baseUrl, pmSess, 'GET', '/api/v1/reports/views/inventory_fifo_valuation')).status, 403);
    assert.equal((await apiJson(baseUrl, storeSess, 'GET', '/api/v1/reports/views/inventory_fifo_valuation')).status, 200);
    assert.equal((await apiJson(baseUrl, storeSess, 'GET', '/api/v1/reports/views/inventory_movement_register')).status, 200);
    assert.equal((await apiJson(baseUrl, storeSess, 'GET', '/api/v1/reports/views/inventory_reversal_history')).status, 200);

    const catSum = await apiJson(baseUrl, storeSess, 'GET', '/api/v1/reports/categories/inventory');
    assert.equal(catSum.status, 200);
    assert.equal(catSum.json.data.availableReports.length, 16);

    const dash = await apiJson(baseUrl, superSess, 'GET', '/api/v1/dashboard/cockpit');
    assert.equal(dash.status, 200);
    assert.ok(dash.json.data.inventory);
    assert.equal(dash.json.data.inventory.authorized, true);

    // 10. Consolidated Remediation Hardening Regression Checks (M13-03..M13-20)
    // 10a. Unseeded concurrent allocateInventoryDocNumber race safety across two independent items (M13-10/M13-11)
    const [raceRcptA, raceRcptB] = await Promise.all([
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
        receiptType: 'MANUAL_RECEIPT',
        lines: [{ itemConfigId: bushCfgId, stockStage: 'BOUGHT_OUT', enteredQty: '2', unitCostInr: '50.0000' }],
      }),
      apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
        receiptType: 'MANUAL_RECEIPT',
        lines: [{ itemConfigId: fgCfgId, stockStage: 'FINISHED_GOOD', enteredQty: '2', unitCostInr: '250.0000' }],
      }),
    ]);
    assert.equal(raceRcptA.status, 201);
    assert.equal(raceRcptB.status, 201);
    await pool.query(`DELETE FROM document_sequences WHERE document_type = 'INVENTORY_RECEIPT_REVERSAL'`);
    const [revSeqRaceA, revSeqRaceB] = await Promise.all([
      apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/receipts/${raceRcptA.json.data.receipt.id}/reverse`, {
        reason: 'Concurrent IRR bootstrap A',
        lines: [{ receiptLineId: raceRcptA.json.data.lines[0].id, reverseQty: '2' }],
      }),
      apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/receipts/${raceRcptB.json.data.receipt.id}/reverse`, {
        reason: 'Concurrent IRR bootstrap B',
        lines: [{ receiptLineId: raceRcptB.json.data.lines[0].id, reverseQty: '2' }],
      }),
    ]);
    assert.equal(revSeqRaceA.status, 201);
    assert.equal(revSeqRaceB.status, 201);
    assert.notEqual(
      revSeqRaceA.json.data.reversal.reversalNumber,
      revSeqRaceB.json.data.reversal.reversalNumber,
    );

    // 10b. Valuation leak prevention across ledger balanceAfterLotJson & lot endpoints (M13-03/M13-04)
    const pmLedger = await apiJson(baseUrl, pmSess, 'GET', '/api/v1/inventory/ledger?limit=5');
    assert.equal(pmLedger.status, 200);
    assert.ok(pmLedger.json.data.length > 0);
    for (const row of pmLedger.json.data as Array<{
      unitCostInr: string | null;
      extendedCostInr: string | null;
      balanceAfterLotJson: { unitCostInr: string | null };
    }>) {
      assert.equal(row.unitCostInr, null);
      assert.equal(row.extendedCostInr, null);
      assert.equal(row.balanceAfterLotJson.unitCostInr, null);
    }
    const storeLedger = await apiJson(baseUrl, storeSess, 'GET', '/api/v1/inventory/ledger?limit=5');
    assert.equal(storeLedger.status, 200);
    assert.ok(storeLedger.json.data[0].unitCostInr !== null);
    assert.ok(storeLedger.json.data[0].balanceAfterLotJson.unitCostInr !== null);

    // 10c. Mixed QC disposition dual ledger entries & status gate + FG eligibility flow (M13-07/M13-08)
    const bushMixRcpt = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'MANUAL_RECEIPT',
      vendorId: vendor.id,
      lines: [
        {
          itemConfigId: bushCfgId,
          stockStage: 'BOUGHT_OUT',
          enteredQty: '3',
          unitCostInr: '50.0000',
          requiresQc: true,
        },
      ],
    });
    assert.equal(bushMixRcpt.status, 201);
    const bushMixLotId = bushMixRcpt.json.data.lots[0].id as string;

    const [mixInsp] = await db
      .insert(schema.qualityInspections)
      .values({
        organizationId: org.id,
        inspectionNumber: 'QIN-M13-MIX',
        inspectionType: 'INCOMING_RAW_MATERIAL',
        checkpointType: 'INCOMING_RAW_MATERIAL',
        partId: compPart.id,
        vendorId: vendor.id,
        inspectedQty: '3.000',
        inspectorUserId: qcUser.id,
        status: 'IN_PROGRESS',
      })
      .returning();

    // Non-terminal IN_PROGRESS inspection must be blocked (409)
    const blockedQc = await apiJson(baseUrl, qcSess, 'POST', `/api/v1/inventory/lots/${bushMixLotId}/qc-disposition`, {
      actionType: 'INITIAL_INSPECTION_DISPOSITION',
      qualityInspectionId: mixInsp.id,
      acceptedQty: '2.0000',
      quarantinedQty: '0.0000',
      rejectedQty: '1.0000',
      reason: 'Should fail while IN_PROGRESS',
    });
    assert.equal(blockedQc.status, 409);

    await db
      .update(schema.qualityInspections)
      .set({
        status: 'SUBMITTED',
        submittedByUserId: qcUser.id,
        submittedAt: new Date(),
      })
      .where(eq(schema.qualityInspections.id, mixInsp.id));

    await db
      .update(schema.qualityInspections)
      .set({
        status: 'PASSED',
        acceptedQty: '2.000',
        rejectedQty: '1.000',
        reworkQty: '0.000',
        approvedByUserId: superUser.id,
        approvedAt: new Date(),
      })
      .where(eq(schema.qualityInspections.id, mixInsp.id));

    const mixedQc = await apiJson(baseUrl, qcSess, 'POST', `/api/v1/inventory/lots/${bushMixLotId}/qc-disposition`, {
      actionType: 'INITIAL_INSPECTION_DISPOSITION',
      qualityInspectionId: mixInsp.id,
      acceptedQty: '2.0000',
      quarantinedQty: '0.0000',
      rejectedQty: '1.0000',
      reason: '2 accepted, 1 rejected on mixed check',
    });
    assert.equal(mixedQc.status, 200);
    assert.equal(mixedQc.json.data.lot.unitCostInr, null, 'QC Head without valuation perm sees null unitCostInr');
    const mixedLedgerRows = await pool.query(
      `SELECT movement_type FROM inventory_stock_ledger WHERE lot_id = $1 ORDER BY occurred_at ASC, id ASC`,
      [bushMixLotId],
    );
    const mixedTypes = mixedLedgerRows.rows.map((r) => String(r.movement_type));
    assert.ok(mixedTypes.includes('QC_ACCEPT_RELEASE') || mixedTypes.includes('QC_PARTIAL_ACCEPT'));
    assert.ok(mixedTypes.includes('QC_REJECT_SCRAP'));

    // Production FG receipt requires qcEligibilityId + valid ceiling, & FG_ELIGIBILITY_RECEIPT verifies it
    const missingEligRcpt = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'PRODUCTION_FG_RECEIPT',
      workOrderId: wo.id,
      lines: [{ itemConfigId: fgCfgId, stockStage: 'FINISHED_GOOD', enteredQty: '2', unitCostInr: '250.0000' }],
    });
    assert.equal(missingEligRcpt.status, 400);

    const [qcWo] = await db
      .insert(schema.qcProductionWorkOrders)
      .values({
        organizationId: org.id,
        workOrderNumber: wo.workOrderNumber,
        partId: fgPart.id,
        partNumberSnapshot: fgPart.partNumber,
        partDescriptionSnapshot: fgPart.partDescription,
        uom: 'NOS',
        plannedQty: '10.000',
        ownershipMode: 'MODULE_11_AUTHORITATIVE',
        authoritativeWorkOrderId: wo.id,
        status: 'IN_PROGRESS',
        createdBy: superUser.id,
        updatedBy: superUser.id,
      })
      .returning();
    const [qcFinalPhase] = await db
      .insert(schema.qcProductionPhases)
      .values({
        organizationId: org.id,
        workOrderId: qcWo.id,
        phaseNumber: 10,
        phaseCode: 'FIN',
        phaseName: 'Final Finishing',
        checkpointType: 'FINISHING_COMPLETION',
        isFinalPhase: true,
        status: 'QC_PASSED',
        eligibleInputQty: '4.000',
        completedGoodQty: '4.000',
        qcReleasedQty: '4.000',
      })
      .returning();
    const [fgInsp] = await db
      .insert(schema.qualityInspections)
      .values({
        organizationId: org.id,
        inspectionNumber: 'QIN-M13-FG',
        inspectionType: 'PHASE_GATE',
        checkpointType: 'FINISHING_COMPLETION',
        workOrderId: qcWo.id,
        phaseId: qcFinalPhase.id,
        partId: fgPart.id,
        inspectedQty: '4.000',
        inspectorUserId: qcUser.id,
        status: 'IN_PROGRESS',
      })
      .returning();
    await db
      .update(schema.qualityInspections)
      .set({ status: 'SUBMITTED', submittedByUserId: qcUser.id, submittedAt: new Date() })
      .where(eq(schema.qualityInspections.id, fgInsp.id));
    await db
      .update(schema.qualityInspections)
      .set({
        status: 'PASSED',
        acceptedQty: '4.000',
        rejectedQty: '0.000',
        reworkQty: '0.000',
        approvedByUserId: superUser.id,
        approvedAt: new Date(),
      })
      .where(eq(schema.qualityInspections.id, fgInsp.id));
    const [fgElig] = await db
      .insert(schema.qcFinishedGoodsEligibility)
      .values({
        organizationId: org.id,
        workOrderId: qcWo.id,
        finalInspectionId: fgInsp.id,
        eligibleQty: '4.000',
        dispatchedQty: '0.000',
        status: 'ELIGIBLE',
        verifiedByUserId: qcUser.id,
      })
      .returning();

    const lookupsAfterElig = await apiJson(baseUrl, qcSess, 'GET', '/api/v1/inventory/lookups');
    assert.equal(lookupsAfterElig.status, 200);
    const eligLookup = (
      lookupsAfterElig.json.data.fgEligibilities as Array<{ id: string; workOrderId: string }>
    ).find((e) => e.id === fgElig.id);
    assert.ok(eligLookup);
    assert.equal(eligLookup.workOrderId, wo.id, 'Lookups must expose authoritativeWorkOrderId for UI filter match');

    const fgRcpt = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/receipts', {
      receiptType: 'PRODUCTION_FG_RECEIPT',
      workOrderId: wo.id,
      lines: [
        {
          itemConfigId: fgCfgId,
          stockStage: 'FINISHED_GOOD',
          enteredQty: '4',
          unitCostInr: '250.0000',
          qcEligibilityId: fgElig.id,
          requiresQc: true,
        },
      ],
    });
    assert.equal(fgRcpt.status, 201);
    const fgProdLotId = fgRcpt.json.data.lots[0].id as string;

    const fgVerify = await apiJson(baseUrl, qcSess, 'POST', `/api/v1/inventory/lots/${fgProdLotId}/qc-disposition`, {
      actionType: 'FG_ELIGIBILITY_RECEIPT',
      qcEligibilityId: fgElig.id,
      acceptedQty: '4.0000',
      quarantinedQty: '0.0000',
      rejectedQty: '0.0000',
      reason: 'FG eligibility batch verified',
    });
    assert.equal(fgVerify.status, 200);
    assert.equal(fgVerify.json.data.lot.qualityStatus, 'ACCEPTED');

    // 10d. Issue -> Partial Return -> Remaining Reverse cost ceiling & netConsumedQty (M13-12/M13-14)
    const issFgBatch = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/issues', {
      itemConfigId: fgCfgId,
      issueType: 'WORK_ORDER_ISSUE',
      workOrderId: wo.id,
      requestedQty: '4',
      reason: 'Issue 4 FG units @ ₹250 each',
    });
    assert.equal(issFgBatch.status, 201);
    const issFgBatchId = issFgBatch.json.data.issue.id as string;

    const retFg1 = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/returns', {
      issueId: issFgBatchId,
      returnQty: '1',
      reason: 'Return 1 unused FG unit',
    });
    assert.equal(retFg1.status, 201);
    const retFg1Id = retFg1.json.data.returnDoc.id as string;

    const revFgRem = await apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/issues/${issFgBatchId}/reverse`, {
      reverseQty: '3',
      reason: 'Reverse remaining 3 FG units',
    });
    assert.equal(revFgRem.status, 201);
    assert.equal(revFgRem.json.data.reversal.totalReversedCostInr, '750.0000');

    // Return-reverse the 1 returned unit -> net consumed becomes 1, verify consumption report reflects 1 (not negative!)
    const revRetFg1 = await apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/returns/${retFg1Id}/reverse`, {
      reason: 'Re-consume returned FG unit',
    });
    assert.equal(revRetFg1.status, 201);
    const prodConsRpt = await apiJson(
      baseUrl,
      storeSess,
      'GET',
      `/api/v1/reports/views/inventory_production_consumption?search=${encodeURIComponent(wo.workOrderNumber)}`,
    );
    assert.equal(prodConsRpt.status, 200);
    const fgConsRow = (
      prodConsRpt.json.data.rows as Array<{ itemCode: string; netConsumedQty: string }>
    ).find((r) => r.itemCode === fgPart.partNumber);
    assert.ok(fgConsRow);
    assert.equal(Number(fgConsRow.netConsumedQty), 1); // issued 4 - reversed 3 - (returned 1 - returnReversed 1) = 1

    // 10e. BOM UOM -> Inventory baseUom conversion in /material-requirements (M13-13)
    const bomGRev = await db.transaction(async (tx) => {
      const [bomGHdr] = await tx
        .insert(schema.bomHeaders)
        .values({ bomNumber: 'BOM-M13-G', parentPartId: compPart.id, isActive: true, createdBy: superUser.id, updatedBy: superUser.id })
        .returning();
      const [rev] = await tx
        .insert(schema.bomRevisions)
        .values({
          bomId: bomGHdr.id,
          revisionNumber: 1,
          status: 'DRAFT',
          createdBy: superUser.id,
          updatedBy: superUser.id,
        })
        .returning();
      await tx.insert(schema.bomLines).values({
        bomRevisionId: rev.id,
        lineNumber: 1,
        componentType: 'RAW_MATERIAL_SIZE',
        rawMaterialId: rm.id,
        rawMaterialSizeId: rmSize.id,
        quantityPerParent: '500.0000',
        uom: 'G',
        scrapPct: '0.0000',
        makeBuy: 'BUY',
        createdBy: superUser.id,
        updatedBy: superUser.id,
      });
      await tx
        .update(schema.bomRevisions)
        .set({
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          activatedBy: superUser.id,
          activatedAt: nowDt,
        })
        .where(eq(schema.bomRevisions.id, rev.id));
      await tx.update(schema.bomHeaders).set({ activeRevisionId: rev.id }).where(eq(schema.bomHeaders.id, bomGHdr.id));
      return rev;
    });
    const [woG] = await db
      .insert(schema.productionWorkOrders)
      .values({
        organizationId: org.id,
        workOrderNumber: 'WO-2026-990002',
        sourceType: 'STOCK_REPLENISHMENT',
        partId: compPart.id,
        partNumberSnapshot: compPart.partNumber,
        partNameSnapshot: compPart.partDescription,
        routingId: rtgHdr.id,
        routingRevisionId: rtgRev.id,
        bomRevisionId: bomGRev.id,
        routingCodeSnapshot: 'RTG-M13-01',
        routingRevisionNumberSnapshot: 1,
        plannedQty: '4.000',
        uom: 'NOS',
        status: 'RELEASED',
        createdBy: superUser.id,
        updatedBy: superUser.id,
      })
      .returning();
    const matReqG = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/inventory/work-orders/${woG.id}/material-requirements`);
    assert.equal(matReqG.status, 200);
    assert.equal(matReqG.json.data.requirements[0].bomUom, 'G');
    assert.equal(matReqG.json.data.requirements[0].baseUom, 'KG');
    assert.equal(matReqG.json.data.requirements[0].requiredQty, '2.0000'); // 4 * 500 G = 2000 G = 2.0000 KG

    // 10f. Maker-Checker Adjustment Approval & SCRAP_WRITE_OFF permission + Reservation release idempotency (M13-15/M13-16)
    const scrapDenied = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/inventory/adjustments', {
      itemConfigId: rmCfgId,
      lotId: lot1Id,
      adjustmentType: 'SCRAP_WRITE_OFF',
      qty: '1',
      reasonCode: 'SCRAP',
      reasonNotes: 'PM lacks create/approve perm for write-off',
    });
    assert.equal(scrapDenied.status, 403);

    const storeAdj = await apiJson(baseUrl, storeSess, 'POST', '/api/v1/inventory/adjustments', {
      itemConfigId: rmCfgId,
      lotId: lot1Id,
      adjustmentType: 'INCREASE',
      qty: '1',
      reasonCode: 'RECOUNT',
      reasonNotes: 'Awaiting independent maker-checker signoff',
    });
    assert.equal(storeAdj.status, 201);
    const storeAdjId = storeAdj.json.data.adjustment.id as string;

    const selfApproveDenied = await apiJson(baseUrl, storeSess, 'POST', `/api/v1/inventory/adjustments/${storeAdjId}/approve`, {});
    assert.equal(selfApproveDenied.status, 403);
    const approvedAdj = await apiJson(baseUrl, superSess, 'POST', `/api/v1/inventory/adjustments/${storeAdjId}/approve`, {});
    assert.equal(approvedAdj.status, 200);
    assert.equal(approvedAdj.json.data.adjustment.approvedByUserId, superUser.id);

    // Reservation release idempotency replay
    const resForIdem = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/inventory/reservations', {
      itemConfigId: rmCfgId,
      sourceType: 'WORK_ORDER',
      workOrderId: woG.id,
      requestedQty: '1.0000',
    });
    assert.equal(resForIdem.status, 201);
    const resIdemId = resForIdem.json.data.reservation.id as string;
    const relA = await apiJson(baseUrl, pmSess, 'POST', `/api/v1/inventory/reservations/${resIdemId}/release`, {
      reason: 'Idempotent release test',
      idempotencyKey: 'rel-idem-001',
    });
    const relB = await apiJson(baseUrl, pmSess, 'POST', `/api/v1/inventory/reservations/${resIdemId}/release`, {
      reason: 'Idempotent release test',
      idempotencyKey: 'rel-idem-001',
    });
    assert.equal(relA.status, 200);
    assert.equal(relB.status, 200);
    assert.equal(relB.json.data.idempotentHit, true);

    // 10g. Migration 0034 lot & document immutability trigger guards (M13-16)
    await assert.rejects(() => pool.query(`DELETE FROM inventory_lots WHERE id = $1`, [lot1Id]), /cannot be deleted/i);
    await assert.rejects(
      () => pool.query(`UPDATE inventory_lots SET unit_cost_inr = 999 WHERE id = $1`, [lot1Id]),
      /immutable/i,
    );
    await assert.rejects(
      () => pool.query(`UPDATE inventory_receipts SET notes = 'tamper' WHERE id = $1`, [bushRcptId]),
      /immutable/i,
    );
  });
});
