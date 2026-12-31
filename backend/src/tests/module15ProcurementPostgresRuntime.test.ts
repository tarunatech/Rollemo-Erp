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
import { sql } from 'drizzle-orm';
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
const TEST_PASSWORD = 'Rollamo#Module15!2026';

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
let adminUserId = '';
let qcApproverUserId = '';
let vendorId = '';
let inactiveVendorId = '';
let partId = '';
let partCfgId = '';
let mrId = '';
let mrLineId = '';
let adminSess: HttpSession;
let buyerSess: HttpSession;
let approverSess: HttpSession;
let storeSess: HttpSession;
let noPermSess: HttpSession;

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
  assert.equal(res.status, 200, `Login failed for ${email}`);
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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m15-pg-'));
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
  assert.ok(files.includes('0037_phase15_procurement_grn.sql'));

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
    const keys = r.permissionKeys === '*' ? INITIAL_PERMISSIONS.map((p) => p.key) : r.permissionKeys;
    const links = keys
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
      code: 'ROL-15',
      country: 'India',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();
  orgId = org!.id;

  const [vCat] = await db
    .insert(schema.vendorCategories)
    .values({
      code: 'RAW_MAT',
      name: 'Raw Material Suppliers',
      isSystem: true,
      isActive: true,
    })
    .returning();

  const [activeV, inactV] = await db
    .insert(schema.vendors)
    .values([
      {
        vendorCode: 'VND-00001',
        legalName: 'Apex Precision Alloys Pvt Ltd',
        displayName: 'Apex Precision Alloys',
        categoryId: vCat!.id,
        vendorType: 'MANUFACTURER',
        status: 'ACTIVE',
        gstin: '27AABCA1234F1Z5',
        pan: 'AABCA1234F',
        paymentTerms: 'Net 30',
        creditPeriodDays: 30,
        defaultCurrency: 'INR',
      },
      {
        vendorCode: 'VND-00002',
        legalName: 'Legacy Inactive Supplier',
        displayName: 'Legacy Inactive Supplier',
        categoryId: vCat!.id,
        vendorType: 'TRADER',
        status: 'INACTIVE',
        defaultCurrency: 'INR',
      },
    ])
    .returning();
  vendorId = activeV!.id;
  inactiveVendorId = inactV!.id;

  const pwHash = await argon2.hash(TEST_PASSWORD);
  const [adminU, buyerU, apprU, storeU, viewerU] = await db
    .insert(schema.users)
    .values([
      { email: 'admin.m15@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'buyer.m15@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'appr.m15@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'store.m15@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'viewer.m15@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
    ])
    .returning();

  const superRole = roleRows.find((r) => r.code === 'SUPER_ADMIN')!;
  adminUserId = adminU!.id;
  qcApproverUserId = apprU!.id;
  const purchaseRole = roleRows.find((r) => r.code === 'PURCHASE_MANAGER')!;
  const storeRole = roleRows.find((r) => r.code === 'STORE_MANAGER')!;
  await db.insert(schema.userRoles).values([
    { userId: adminU!.id, roleId: superRole.id },
    { userId: buyerU!.id, roleId: purchaseRole.id },
    { userId: apprU!.id, roleId: purchaseRole.id },
    { userId: storeU!.id, roleId: storeRole.id },
  ]);

  const [part] = await db
    .insert(schema.parts)
    .values({
      partNumber: 'PIN-M15-01',
      partDescription: 'Guide Pillar Pin D20',
      itemType: 'BOUGHT_OUT',
      uom: 'NOS',
      isActive: true,
      createdBy: adminU!.id,
    })
    .returning();
  partId = part!.id;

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

  adminSess = await loginSession(ctx.baseUrl, 'admin.m15@rollamo.in');
  buyerSess = await loginSession(ctx.baseUrl, 'buyer.m15@rollamo.in');
  approverSess = await loginSession(ctx.baseUrl, 'appr.m15@rollamo.in');
  storeSess = await loginSession(ctx.baseUrl, 'store.m15@rollamo.in');
  noPermSess = await loginSession(ctx.baseUrl, 'viewer.m15@rollamo.in');

  // Seed Inventory item config
  const cfg = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/items', {
    itemKind: 'PART',
    partId,
    allowFractionalQty: false,
  });
  assert.equal(cfg.status, 201);
  partCfgId = cfg.json.data.id;

  // Seed & approve a Material Request (10 NOS) for procurement intake
  const mrCreate = await apiJson(ctx.baseUrl, storeSess, 'POST', '/api/v1/material-requests', {
    requestingDepartment: 'Tool Room',
    requiredByDate: '2027-02-01',
    purpose: 'Guide pin procurement test',
    lines: [{ itemKind: 'PART', partId, requestedQty: '10', uom: 'NOS' }],
  });
  assert.equal(mrCreate.status, 201);
  mrId = mrCreate.json.data.request.id;
  mrLineId = mrCreate.json.data.lines[0].id;

  const mrSub = await apiJson(
    ctx.baseUrl,
    storeSess,
    'POST',
    `/api/v1/material-requests/${mrId}/submit`,
    {},
  );
  assert.equal(mrSub.status, 200);
  const mrAppr = await apiJson(
    ctx.baseUrl,
    adminSess,
    'POST',
    `/api/v1/material-requests/${mrId}/review`,
    { lineDecisions: [{ lineId: mrLineId, approvedQty: '10', decision: 'APPROVE' }] },
  );
  assert.equal(mrAppr.status, 200);
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool().catch(() => {});
  await ctx.pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore teardown error
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 15 Procurement & GRN — End-to-End PostgreSQL Runtime', () => {
  it('enforces RBAC, vendor eligibility, MR demand ceiling, SoD, immutable approved PO snapshots, partial & concurrent GRNs, QC quarantine, reversal, and append-only history', async () => {
    // RBAC 403
    const denied = await apiJson(ctx!.baseUrl, noPermSess, 'GET', '/api/v1/procurement/purchase-orders');
    assert.equal(denied.status, 403);

    // Inactive vendor rejected (409)
    const badVendor = await apiJson(ctx!.baseUrl, buyerSess, 'POST', '/api/v1/procurement/purchase-orders', {
      vendorId: inactiveVendorId,
      orderDate: '2026-12-26',
      lines: [{ itemKind: 'PART', partId, orderedQty: '2', uom: 'NOS', unitPrice: '100' }],
    });
    assert.equal(badVendor.status, 409);

    // Create PO #1 for 6 of 10 approved MR qty with idempotency key
    const poIdem = `po-m15-${Date.now()}`;
    const po1 = await apiJson(ctx!.baseUrl, buyerSess, 'POST', '/api/v1/procurement/purchase-orders', {
      sourceType: 'MATERIAL_REQUEST',
      vendorId,
      materialRequestId: mrId,
      orderDate: '2026-12-26',
      expectedDeliveryDate: '2027-01-10',
      otherChargesAmount: '100',
      idempotencyKey: poIdem,
      lines: [
        {
          itemKind: 'PART',
          partId,
          materialRequestId: mrId,
          materialRequestLineId: mrLineId,
          orderedQty: '6',
          uom: 'NOS',
          unitPrice: '500',
          discountPct: '10',
          taxPct: '18',
        },
      ],
    });
    assert.equal(po1.status, 201, JSON.stringify(po1.json));
    const po1Id = po1.json.data.purchaseOrder.id;
    const po1LineId = po1.json.data.lines[0].id;
    assert.match(po1.json.data.purchaseOrder.poNumber, /^PO-/);
    assert.equal(po1.json.data.purchaseOrder.subtotalAmount, '3000.0000');
    assert.equal(po1.json.data.purchaseOrder.discountAmount, '300.0000');
    assert.equal(po1.json.data.purchaseOrder.taxableAmount, '2700.0000');
    assert.equal(po1.json.data.purchaseOrder.taxAmount, '486.0000');
    assert.equal(po1.json.data.purchaseOrder.grandTotalAmount, '3286.0000');

    // Idempotency replay returns 200 with same PO
    const replay = await apiJson(ctx!.baseUrl, buyerSess, 'POST', '/api/v1/procurement/purchase-orders', {
      sourceType: 'MATERIAL_REQUEST',
      vendorId,
      orderDate: '2026-12-26',
      idempotencyKey: poIdem,
      lines: [{ itemKind: 'PART', partId, orderedQty: '6', uom: 'NOS', unitPrice: '500' }],
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json.data.purchaseOrder.id, po1Id);

    // Over-ordering beyond remaining MR approved qty (4 remaining) blocked with 409
    const overMr = await apiJson(ctx!.baseUrl, buyerSess, 'POST', '/api/v1/procurement/purchase-orders', {
      sourceType: 'MATERIAL_REQUEST',
      vendorId,
      materialRequestId: mrId,
      orderDate: '2026-12-26',
      lines: [
        {
          itemKind: 'PART',
          partId,
          materialRequestId: mrId,
          materialRequestLineId: mrLineId,
          orderedQty: '5',
          uom: 'NOS',
          unitPrice: '500',
        },
      ],
    });
    assert.equal(overMr.status, 409, JSON.stringify(overMr.json));

    // Cannot create GRN against DRAFT PO (409)
    const draftGrn = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
      purchaseOrderId: po1Id,
      receivedDate: '2026-12-27',
      lines: [{ purchaseOrderLineId: po1LineId, receivedQty: '2' }],
    });
    assert.equal(draftGrn.status, 409);

    // Submit PO #1
    const sub = await apiJson(ctx!.baseUrl, buyerSess, 'POST', `/api/v1/procurement/purchase-orders/${po1Id}/submit`, {
      notes: 'Ready for PO approval',
    });
    assert.equal(sub.status, 200);
    assert.equal(sub.json.data.purchaseOrder.status, 'SUBMITTED');

    // SoD: creator/submitter cannot approve own PO (403)
    const selfAppr = await apiJson(
      ctx!.baseUrl,
      buyerSess,
      'POST',
      `/api/v1/procurement/purchase-orders/${po1Id}/approve`,
      {},
    );
    assert.equal(selfAppr.status, 403);

    // Separate approver approves PO #1
    const appr = await apiJson(
      ctx!.baseUrl,
      approverSess,
      'POST',
      `/api/v1/procurement/purchase-orders/${po1Id}/approve`,
      { notes: 'Approved commercial terms' },
    );
    assert.equal(appr.status, 200);
    assert.equal(appr.json.data.purchaseOrder.status, 'APPROVED');

    // Immutable commercial snapshot: editing APPROVED PO blocked (409)
    const badEdit = await apiJson(ctx!.baseUrl, buyerSess, 'PATCH', `/api/v1/procurement/purchase-orders/${po1Id}`, {
      notes: 'Trying to tamper after approval',
    });
    assert.equal(badEdit.status, 409);

    // Partial GRN #1 (4 of 6) posted via Store Manager
    const grn1 = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
      purchaseOrderId: po1Id,
      receivedDate: '2026-12-27',
      challanNumber: 'CH-1001',
      vehicleNumber: 'MH-12-AB-1234',
      idempotencyKey: `grn1-${Date.now()}`,
      lines: [
        {
          purchaseOrderLineId: po1LineId,
          receivedQty: '4',
          supplierBatchNumber: 'BATCH-A1',
        },
      ],
    });
    assert.equal(grn1.status, 201, JSON.stringify(grn1.json));
    const grn1Id = grn1.json.data.grn.id;
    const grn1LineId = grn1.json.data.lines[0].id;
    assert.match(grn1.json.data.grn.grnNumber, /^GRN-/);
    assert.equal(grn1.json.data.grn.status, 'QC_PENDING');
    assert.ok(grn1.json.data.grn.inventoryReceiptId, 'Expected linked Module 13 inventory receipt');

    // CRITICAL INVARIANT: Material in PENDING_QC MUST be quarantined, NOT usable availableQty!
    const lotRows = await ctx!.db.execute(
      sql`SELECT quality_status, available_qty::text, quarantined_qty::text FROM inventory_lots WHERE organization_id = ${orgId} AND item_config_id = ${partCfgId}`,
    );
    assert.equal(lotRows.rows.length, 1);
    assert.equal((lotRows.rows[0] as any).quality_status, 'PENDING_QC');
    assert.equal((lotRows.rows[0] as any).available_qty, '0.0000');
    assert.equal((lotRows.rows[0] as any).quarantined_qty, '4.0000');

    // Over-receipt (3 when only 2 remain) blocked (409)
    const overGrn = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
      purchaseOrderId: po1Id,
      receivedDate: '2026-12-28',
      lines: [{ purchaseOrderLineId: po1LineId, receivedQty: '3' }],
    });
    assert.equal(overGrn.status, 409);

    // Concurrent GRN race (2 simultaneous attempts for 2 each when only 2 remain)
    const [raceA, raceB] = await Promise.all([
      apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
        purchaseOrderId: po1Id,
        receivedDate: '2026-12-28',
        lines: [{ purchaseOrderLineId: po1LineId, receivedQty: '2' }],
      }),
      apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
        purchaseOrderId: po1Id,
        receivedDate: '2026-12-28',
        lines: [{ purchaseOrderLineId: po1LineId, receivedQty: '2' }],
      }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [201, 409], `Expected [201, 409], got ${JSON.stringify(raceStatuses)}`);
    const grn2 = raceA.status === 201 ? raceA : raceB;
    const grn2Id = grn2.json.data.grn.id;
    const grn2InvReceiptId = grn2.json.data.grn.inventoryReceiptId;

    // M15-04: Duplicate grnLineId rejected (400)
    const dupQc = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/qc-result`, {
      lines: [
        { grnLineId: grn1LineId, acceptedQty: '2', rejectedQty: '0', quarantinedQty: '2' },
        { grnLineId: grn1LineId, acceptedQty: '2', rejectedQty: '0', quarantinedQty: '2' },
      ],
    });
    assert.equal(dupQc.status, 400, JSON.stringify(dupQc.json));

    // M15-04: Incomplete sum (acc + rej + quar < received) rejected (400)
    const incQc = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/qc-result`, {
      lines: [{ grnLineId: grn1LineId, acceptedQty: '2', rejectedQty: '1', quarantinedQty: '0' }],
    });
    assert.equal(incQc.status, 400, JSON.stringify(incQc.json));

    // M15-04: Attempt without qcInspectionId fails Module 13 gate (400) and rolls back atomically
    const noInspQc = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/qc-result`, {
      lines: [{ grnLineId: grn1LineId, acceptedQty: '3', rejectedQty: '1', quarantinedQty: '0' }],
    });
    assert.equal(noInspQc.status, 400, JSON.stringify(noInspQc.json));

    // Seed real Module 18 INCOMING_RAW_MATERIAL quality inspection record (respecting immutability trigger)
    const [qcInsp] = await ctx!.db
      .insert(schema.qualityInspections)
      .values({
        organizationId: orgId,
        inspectionNumber: `QIN-M15-${Date.now()}`,
        inspectionType: 'INCOMING_RAW_MATERIAL',
        checkpointType: 'INCOMING_RAW_MATERIAL',
        status: 'PENDING',
        partId,
        vendorId,
        inspectorUserId: adminUserId,
        grnReference: grn1.json.data.grn.grnNumber,
        inspectedQty: '4.0000',
        acceptedQty: '0.0000',
        rejectedQty: '0.0000',
      })
      .returning();
    await ctx!.db.execute(
      sql`UPDATE quality_inspections SET status = 'SUBMITTED', submitted_by_user_id = ${adminUserId}, submitted_at = NOW() WHERE id = ${qcInsp!.id}`,
    );
    await ctx!.db.execute(
      sql`UPDATE quality_inspections SET status = 'PARTIALLY_ACCEPTED', approved_by_user_id = ${qcApproverUserId}, approved_at = NOW(), accepted_qty = '3.0000', rejected_qty = '1.0000' WHERE id = ${qcInsp!.id}`,
    );

    // Record Incoming QC result on GRN #1 (3 accepted, 1 rejected) -> atomically updates Module 13 lot
    const qcRes = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/qc-result`, {
      lines: [
        {
          grnLineId: grn1LineId,
          acceptedQty: '3',
          rejectedQty: '1',
          quarantinedQty: '0',
          qcInspectionId: qcInsp!.id,
        },
      ],
    });
    assert.equal(qcRes.status, 200, JSON.stringify(qcRes.json));
    assert.equal(qcRes.json.data.grn.status, 'PARTIALLY_ACCEPTED');

    // Verify Module 13 lot synced atomically (3 available, 1 rejected, 0 quarantined)
    const grn1LotRows = await ctx!.db.execute(
      sql`SELECT available_qty::text, rejected_qty::text, quarantined_qty::text FROM inventory_lots WHERE id = ${grn1.json.data.lines[0].inventoryLotId}`,
    );
    assert.equal((grn1LotRows.rows[0] as any).available_qty, '3.0000');
    assert.equal((grn1LotRows.rows[0] as any).rejected_qty, '1.0000');
    assert.equal((grn1LotRows.rows[0] as any).quarantined_qty, '0.0000');

    // M15-04: Repeated QC disposition rejected (409)
    const repeatQc = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/qc-result`, {
      lines: [{ grnLineId: grn1LineId, acceptedQty: '4', rejectedQty: '0', quarantinedQty: '0' }],
    });
    assert.equal(repeatQc.status, 409, JSON.stringify(repeatQc.json));

    // M15-02: Reversing GRN #1 (already partially rejected in Inventory) is blocked (409) without corrupting PO
    const blockedRev = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn1Id}/reverse`, {
      reason: 'Should fail because 1 unit already rejected',
    });
    assert.equal(blockedRev.status, 409, JSON.stringify(blockedRev.json));

    // M15-02: Reversing GRN #2 (all 2 units still quarantined) succeeds atomically & reverses Module 13 receipt
    const revRes = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/procurement/grns/${grn2Id}/reverse`, {
      reason: 'Damaged shipment return to vendor',
    });
    assert.equal(revRes.status, 200, JSON.stringify(revRes.json));
    assert.equal(revRes.json.data.grn.status, 'REVERSED');

    const invRcptRow = await ctx!.db.execute(
      sql`SELECT status FROM inventory_receipts WHERE id = ${grn2InvReceiptId}`,
    );
    assert.equal((invRcptRow.rows[0] as any).status, 'REVERSED');

    const poAfter = await apiJson(ctx!.baseUrl, buyerSess, 'GET', `/api/v1/procurement/purchase-orders/${po1Id}`);
    assert.equal(poAfter.json.data.purchaseOrder.status, 'PARTIALLY_RECEIVED');
    assert.equal(poAfter.json.data.lines[0].receivedQty, '4.0000');

    // M15-01: Failure injection — deactivate inventory item config and confirm GRN + PO rollback atomically
    await ctx!.db.execute(
      sql`UPDATE inventory_item_configs SET is_active = false WHERE id = ${partCfgId}`,
    );
    const failedGrn = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/procurement/grns', {
      purchaseOrderId: po1Id,
      receivedDate: '2026-12-29',
      lines: [{ purchaseOrderLineId: po1LineId, receivedQty: '2' }],
    });
    assert.equal(failedGrn.status, 409, JSON.stringify(failedGrn.json));

    // Confirm PO receivedQty rolled back (still 4.0000) and no orphaned GRN created
    const poRollback = await apiJson(ctx!.baseUrl, buyerSess, 'GET', `/api/v1/procurement/purchase-orders/${po1Id}`);
    assert.equal(poRollback.json.data.lines[0].receivedQty, '4.0000');
    const grnCountRows = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM goods_receipt_notes WHERE organization_id = ${orgId}`,
    );
    assert.equal((grnCountRows.rows[0] as any).cnt, 2);

    // Restore item config active
    await ctx!.db.execute(
      sql`UPDATE inventory_item_configs SET is_active = true WHERE id = ${partCfgId}`,
    );

    // Append-only trigger rejects direct SQL UPDATE on purchase_order_history
    const histId = poAfter.json.data.history[0].id;
    await assert.rejects(
      () =>
        ctx!.pool.query(`UPDATE purchase_order_history SET action = 'TAMPERED' WHERE id = $1`, [
          histId,
        ]),
      /append-only/i,
    );
  });
});
