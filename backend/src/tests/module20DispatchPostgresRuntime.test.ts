import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
const TEST_PASSWORD = 'Rollamo#Module20!2026';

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
let customerId = '';
let salesOrderId = '';
let salesOrderItemId = '';
let itemConfigId = '';
let lotAId = '';
let lotBId = '';
let storeSess: HttpSession;
let financeSess: HttpSession;
let adminSess: HttpSession;
let noPermSess: HttpSession;
let storeUserIdGlobal = '';
let adminUserIdGlobal = '';
let partIdGlobal = '';
let rfqIdGlobal = '';
let rfqItemIdGlobal = '';
let dfmIdGlobal = '';
let costSheetIdGlobal = '';
let qtIdGlobal = '';
let qtItemIdGlobal = '';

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
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m20-pg-'));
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
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    } finally {
      client.release();
    }
  }

  const db = drizzle(pool, { schema });

  for (const p of INITIAL_PERMISSIONS) {
    await db
      .insert(schema.permissions)
      .values({ key: p.key, module: p.module, resource: p.resource, action: p.action, description: p.description })
      .onConflictDoNothing();
  }
  const allPerms = await db.select().from(schema.permissions);
  const permByKey = new Map(allPerms.map((p) => [p.key, p.id]));

  for (const r of INITIAL_ROLES) {
    const [roleRow] = await db
      .insert(schema.roles)
      .values({ code: r.code, name: r.name, description: r.description, isSystem: r.isSystem, isActive: true })
      .onConflictDoNothing()
      .returning();
    const resolvedRole =
      roleRow ?? (await db.query.roles.findFirst({ where: (tbl, { eq }) => eq(tbl.code, r.code) }))!;
    const keys = r.permissionKeys.includes('*') ? allPerms.map((p) => p.key) : r.permissionKeys;
    for (const k of keys) {
      const pid = permByKey.get(k);
      if (pid) {
        await db.insert(schema.rolePermissions).values({ roleId: resolvedRole.id, permissionId: pid }).onConflictDoNothing();
      }
    }
  }

  for (const seq of DEFAULT_DOCUMENT_SEQUENCES) {
    await db
      .insert(schema.documentSequences)
      .values({
        documentType: seq.documentType,
        prefix: seq.prefix,
        padding: seq.padding,
        resetCycle: seq.resetCycle,
        currentPeriod: computePeriodLabel(seq.resetCycle, new Date()),
        nextNumber: 1,
        isActive: true,
      })
      .onConflictDoNothing();
  }

  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: 'Rollamo Precision Engineering Pvt Ltd',
      legalName: 'Rollamo Precision Engineering Pvt Ltd',
      code: 'ROLLAMO-M20',
      gstin: '24AAACR1234F1Z5',
      country: 'India',
      state: 'Gujarat',
      city: 'Ankleshwar',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();
  orgId = org!.id;

  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const roleRows = await db.select().from(schema.roles);
  const roleByCode = new Map(roleRows.map((r) => [r.code, r.id]));

  const createUser = async (email: string, firstName: string, roleCode: string) => {
    const [u] = await db.insert(schema.users).values({ email, passwordHash, status: 'ACTIVE' }).returning();
    await db.insert(schema.employeeProfiles).values({ userId: u!.id, employeeCode: `EMP-${u!.id.slice(0, 6)}`, firstName, lastName: 'User', isActive: true });
    await db.insert(schema.userRoles).values({ userId: u!.id, roleId: roleByCode.get(roleCode)! });
    return u!;
  };

  const storeUser = await createUser('store.m20@rollamo.test', 'Store Mgr', 'STORE_MANAGER');
  storeUserIdGlobal = storeUser.id;
  await createUser('fin.m20@rollamo.test', 'Finance Mgr', 'FINANCE_MANAGER');
  const adminUser = await createUser('admin.m20@rollamo.test', 'Super Admin', 'SUPER_ADMIN');
  adminUserIdGlobal = adminUser.id;
  await createUser('noperm.m20@rollamo.test', 'Employee', 'EMPLOYEE');

  const [cust] = await db
    .insert(schema.customers)
    .values({
      customerCode: 'CUST-M20-01',
      name: 'Apex Engineering India',
      legalName: 'Apex Engineering India Pvt Ltd',
      customerType: 'ACTIVE_CUSTOMER',
      gstin: '24AABCA9999K1Z2',
      billingState: 'Gujarat',
      billingCountry: 'India',
      isActive: true,
    })
    .returning();
  customerId = cust!.id;

  const [part] = await db
    .insert(schema.parts)
    .values({
      partNumber: 'PART-M20-01',
      partDescription: 'Precision Forged Shaft',
      uom: 'NOS',
      itemType: 'BOUGHT_OUT',
      createdBy: storeUser.id,
    })
    .returning();
  partIdGlobal = part!.id;

  const [rfq] = await db
    .insert(schema.rfqs)
    .values({ rfqNumber: 'RFQ-2026-000010', customerId, status: 'QUOTED' })
    .returning();
  rfqIdGlobal = rfq!.id;
  const [rfqItem] = await db
    .insert(schema.rfqItems)
    .values({
      rfqId: rfq!.id,
      lineNumber: 1,
      customerPartNumber: 'PART-M20-01',
      partName: 'Precision Forged Shaft',
      quantity: '300.000',
      uom: 'NOS',
      status: 'QUOTED',
    })
    .returning();
  rfqItemIdGlobal = rfqItem!.id;

  const now = new Date();
  const [dfm] = await db
    .insert(schema.dfmReviews)
    .values({
      dfmNumber: 'DFM-2026-000010',
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      reviewCycleNumber: 1,
      noDrawingWaiverReason: 'Test waiver',
      status: 'APPROVED',
      feasibilityOutcome: 'FEASIBLE',
      recommendedMaterial: 'EN19',
      recommendedProcess: 'CNC',
      riskLevel: 'LOW',
      submittedAt: now,
      submittedBy: storeUser.id,
      approvedAt: now,
      approvedBy: storeUser.id,
      createdBy: storeUser.id,
      updatedBy: storeUser.id,
    })
    .returning();
  dfmIdGlobal = dfm!.id;

  const [costSheet] = await db
    .insert(schema.costingSheets)
    .values({
      costingNumber: 'COST-2026-000010',
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      dfmReviewId: dfm!.id,
      versionNumber: 1,
      status: 'APPROVED',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '100.000',
      unitOfMeasure: 'NOS',
      pricingMethod: 'MARKUP_ON_COST',
      targetMarginOrMarkupPct: '25.0000',
      contingencyPct: '0.0000',
      roundingMode: 'HALF_UP',
      roundingStep: '0.0100',
      validityDays: 30,
      paymentTerms: 'Net 30',
      deliveryTerms: 'Ex-Works',
      leadTimeDays: 15,
      engineeringSnapshotJson: { dfmReviewId: dfm!.id, dfmNumber: dfm!.dfmNumber } as never,
      totalMfgCostPerUnit: '75.0000',
      recommendedSellingPricePerUnit: '100.0000',
      effectiveMarginPct: '25.0000',
      oneTimeToolingTotal: '0.0000',
      oneTimeChargesTotal: '0.0000',
      totalBatchSellingValue: '10000.0000',
      formulaVersion: '1.0.0',
      engineVersion: '2F.1.0',
      calculationHash: 'e'.repeat(64),
      calculatedAt: now,
      calculatedBy: storeUser.id,
      submittedAt: now,
      submittedBy: storeUser.id,
      approvedAt: now,
      approvedBy: storeUser.id,
      createdBy: storeUser.id,
      updatedBy: storeUser.id,
    })
    .returning();
  costSheetIdGlobal = costSheet!.id;

  const [qt] = await db
    .insert(schema.quotationHeaders)
    .values({
      organizationId: orgId,
      customerId,
      rfqId: rfq!.id,
      quotationNumber: 'QT-2026-000010',
      revisionNumber: 1,
      displayNumber: 'QT-2026-000010 R01',
      status: 'DRAFT',
      quoteDate: '2026-12-01',
      validUntil: '2026-12-31',
      customerNameSnapshot: 'Apex Engineering India Pvt Ltd',
      issuerLegalNameSnapshot: 'Rollamo Precision Engineering Pvt Ltd',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      calculationHash: 'f'.repeat(64),
    } as never)
    .returning();
  qtIdGlobal = qt!.id;

  const [qtItem] = await db
    .insert(schema.quotationItems)
    .values({
      quotationId: qt!.id,
      lineNumber: 1,
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      costingSheetId: costSheet!.id,
      dfmReviewId: dfm!.id,
      customerPartNumber: 'PART-M20-01',
      partName: 'Precision Forged Shaft',
      uom: 'NOS',
      dfmNumber: dfm!.dfmNumber,
      sourceCostingNumber: costSheet!.costingNumber,
      sourceCostingVersion: 1,
      sourceReferenceQty: '300.000',
      sourceCalculationHash: costSheet!.calculationHash,
      sourceFormulaVersion: '1.0.0',
      sourceEngineVersion: '2F.1.0',
      sourceApprovedBy: storeUser.id,
      sourceApprovedAt: now,
      quotedQuantity: '300.000',
      unitSellingPrice: '100.0000',
      lineDiscountPct: '0.0000',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  qtItemIdGlobal = qtItem!.id;

  await db.update(schema.quotationHeaders).set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: now }).where(sql`id = ${qt!.id}`);
  await db.update(schema.quotationHeaders).set({ status: 'APPROVED', approvedAt: now, approvedBy: storeUser.id }).where(sql`id = ${qt!.id}`);
  await db.update(schema.quotationHeaders).set({ status: 'ISSUED', issuedAt: now, issueDate: '2026-12-01' }).where(sql`id = ${qt!.id}`);
  await db.update(schema.quotationHeaders).set({ status: 'ACCEPTED', acceptedAt: now }).where(sql`id = ${qt!.id}`);

  const [so] = await db
    .insert(schema.salesOrderHeaders)
    .values({
      organizationId: orgId,
      customerId,
      quotationId: qt!.id,
      salesOrderNumber: 'SO-2026-000010',
      currentRevisionNumber: 1,
      displayNumber: 'SO-2026-000010 R01',
      status: 'DRAFT',
      customerPoNumber: 'CPO-M20-100',
      customerPoDate: '2026-12-15',
      orderDate: '2026-12-15',
      quotationNumberSnapshot: 'QT-2026-000010',
      quotationRevisionSnapshot: 1,
      quotationDisplayNumberSnapshot: 'QT-2026-000010 R01',
      quotationCalculationHashSnapshot: 'f'.repeat(64),
      customerNameSnapshot: 'Apex Engineering India Pvt Ltd',
      customerGstinSnapshot: '24AABCA9999K1Z2',
      issuerLegalNameSnapshot: 'Rollamo Precision Engineering Pvt Ltd',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      calculationHash: '1'.repeat(64),
    })
    .returning();
  salesOrderId = so!.id;

  const [soItem] = await db
    .insert(schema.salesOrderItems)
    .values({
      salesOrderId,
      lineNumber: 1,
      quotationId: qt!.id,
      quotationItemId: qtItem!.id,
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      costingSheetId: costSheet!.id,
      dfmReviewId: dfm!.id,
      customerPartNumber: 'PART-M20-01',
      partName: 'Precision Forged Shaft',
      uom: 'NOS',
      dfmNumber: dfm!.dfmNumber,
      sourceCostingNumber: costSheet!.costingNumber,
      sourceCostingVersion: 1,
      sourceQuotationQty: '100.000',
      orderedQuantity: '100.000',
      unitSellingPrice: '100.0000',
      lineDiscountPct: '0.0000',
      hsnSacCode: '84831099',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  salesOrderItemId = soItem!.id;

  await db.update(schema.salesOrderHeaders).set({ status: 'PENDING_APPROVAL', submittedAt: now }).where(sql`id = ${salesOrderId}`);
  await db.update(schema.salesOrderHeaders).set({ status: 'CONFIRMED', approvedAt: now, approvedBy: storeUser.id, confirmedAt: now }).where(sql`id = ${salesOrderId}`);

  const [cfg] = await db
    .insert(schema.inventoryItemConfigs)
    .values({
      organizationId: orgId,
      itemKind: 'PART',
      partId: part!.id,
      itemKey: `PART:${part!.id}`,
      baseUom: 'NOS',
      allowFractionalQty: false,
      isInventoryManaged: true,
      requiresQcOnReceipt: false,
      createdBy: storeUser.id,
    })
    .returning();
  itemConfigId = cfg!.id;

  const [lotA] = await db
    .insert(schema.inventoryLots)
    .values({
      organizationId: orgId,
      itemConfigId,
      lotNumber: 'LOT-FG-A',
      stockStage: 'FINISHED_GOOD',
      qualityStatus: 'ACCEPTED',
      uom: 'NOS',
      receivedQty: '60.0000',
      availableQty: '60.0000',
      receivedAt: new Date('2026-12-01T10:00:00Z'),
      createdBy: storeUser.id,
    })
    .returning();
  lotAId = lotA!.id;

  const [lotB] = await db
    .insert(schema.inventoryLots)
    .values({
      organizationId: orgId,
      itemConfigId,
      lotNumber: 'LOT-FG-B',
      stockStage: 'FINISHED_GOOD',
      qualityStatus: 'ACCEPTED',
      uom: 'NOS',
      receivedQty: '40.0000',
      availableQty: '40.0000',
      receivedAt: new Date('2026-12-10T10:00:00Z'),
      createdBy: storeUser.id,
    })
    .returning();
  lotBId = lotB!.id;

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.COOKIE_SECRET = '9f2c7b1e4d8a3f0c5b6e7d8a9c0f1e2d3b4a5c6d7e8f9a0b1c2d3e4f5a6b7c8d';
  process.env.JWT_ACCESS_SECRET = 'm20_runtime_access_key_9f8e7d6c5b4a3210_rollamo_erp';
  process.env.JWT_REFRESH_SECRET = 'm20_runtime_refresh_key_1a2b3c4d5e6f7890_rollamo_erp';

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/index.js');
  const app = createApp();
  const port = await findFreeLoopbackPort();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${port}`;

  ctx = { baseTempDir, pgDir, pool, db, server, closeAppPool: closeDatabasePool, baseUrl };

  storeSess = await loginSession(baseUrl, 'store.m20@rollamo.test');
  financeSess = await loginSession(baseUrl, 'fin.m20@rollamo.test');
  adminSess = await loginSession(baseUrl, 'admin.m20@rollamo.test');
  noPermSess = await loginSession(baseUrl, 'noperm.m20@rollamo.test');
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool();
  await ctx.pool.end();
  execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  fsSync.rmSync(ctx.baseTempDir, { recursive: true, force: true });
});

describe('Module 17 & Module 20 — Dispatch & Delivery Challan PG Runtime Tests', () => {
  let challan1Id = '';

  it('enforces RBAC on /api/v1/dispatch/challans', async () => {
    const res = await apiJson(ctx!.baseUrl, noPermSess, 'GET', '/api/v1/dispatch/challans');
    assert.equal(res.status, 403);
  });

  it('creates DRAFT challan for 70 units without deducting inventory or updating SO', async () => {
    const res = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId,
      challanDate: '2026-12-30',
      vehicleNumber: 'GJ-05-AB-1234',
      lines: [{ salesOrderItemId, itemConfigId, quantity: '70' }],
    });
    assert.equal(res.status, 201);
    challan1Id = res.json.data.header.id;
    assert.equal(res.json.data.header.status, 'DRAFT');

    const [lotA] = await ctx!.db.select().from(schema.inventoryLots).where(eq(schema.inventoryLots.id, lotAId));
    const [soItem] = await ctx!.db.select().from(schema.salesOrderItems).where(eq(schema.salesOrderItems.id, salesOrderItemId));
    assert.equal(lotA!.availableQty, '60.0000');
    assert.equal(soItem!.dispatchedQuantity, '0.000');
  });

  it('finalizes dispatch of 70 units using FIFO (Lot A=60, Lot B=10) and updates SO', async () => {
    const res = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${challan1Id}/dispatch`,
      {},
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.data.header.status, 'DISPATCHED');
    assert.equal(res.json.data.lotAllocations.length, 2);

    const [lotA] = await ctx!.db.select().from(schema.inventoryLots).where(eq(schema.inventoryLots.id, lotAId));
    const [lotB] = await ctx!.db.select().from(schema.inventoryLots).where(eq(schema.inventoryLots.id, lotBId));
    const [soItem] = await ctx!.db.select().from(schema.salesOrderItems).where(eq(schema.salesOrderItems.id, salesOrderItemId));
    const [soHeader] = await ctx!.db.select().from(schema.salesOrderHeaders).where(eq(schema.salesOrderHeaders.id, salesOrderId));

    assert.equal(lotA!.availableQty, '0.0000');
    assert.equal(lotB!.availableQty, '30.0000');
    assert.equal(soItem!.dispatchedQuantity, '70.000');
    assert.equal(soHeader!.status, 'PARTIALLY_COMPLETED');
  });

  it('confirms partial delivery of 50 units and updates SO fulfilledQuantity', async () => {
    const detail = await apiJson(ctx!.baseUrl, storeSess, 'GET', `/api/v1/dispatch/challans/${challan1Id}`);
    const lineId = detail.json.data.lines[0].id;

    const res = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${challan1Id}/deliver`,
      {
        notes: 'Delivered 50 of 70',
        lines: [{ challanLineId: lineId, deliveredQtyDelta: '50' }],
      },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.data.header.status, 'PARTIALLY_DELIVERED');

    const [soItem] = await ctx!.db.select().from(schema.salesOrderItems).where(eq(schema.salesOrderItems.id, salesOrderItemId));
    assert.equal(soItem!.fulfilledQuantity, '50.000');
  });

  it('prevents over-dispatching beyond SO ordered quantity (100)', async () => {
    const res = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId, itemConfigId, quantity: '35' }],
    });
    assert.equal(res.status, 409);
  });

  it('blocks SO cancellation once dispatchedQuantity > 0', async () => {
    const res = await apiJson(
      ctx!.baseUrl,
      adminSess,
      'POST',
      `/api/v1/sales-orders/${salesOrderId}/cancel`,
      { reason: 'Attempting cancel after dispatch' },
    );
    assert.equal(res.status, 409);
  });

  it('dispatches remaining 30 units, enforces Finance invoice limit, and serves challan PDF', async () => {
    const c2 = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId, itemConfigId, quantity: '30' }],
    });
    assert.equal(c2.status, 201);
    const c2Id = c2.json.data.header.id;

    const disp2 = await apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/dispatch/challans/${c2Id}/dispatch`, {});
    assert.equal(disp2.status, 200);

    const [lotB] = await ctx!.db.select().from(schema.inventoryLots).where(eq(schema.inventoryLots.id, lotBId));
    assert.equal(lotB!.availableQty, '0.0000');

    // Finance Sales Invoice for 100 units succeeds
    const invOk = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
      salesOrderId,
      invoiceType: 'DOMESTIC_GST',
      invoiceDate: '2026-12-30',
      lines: [{ salesOrderItemId, quantity: '100.000', gstRatePct: '18.0000' }],
    });
    assert.equal(invOk.status, 201);

    // PDF endpoint returns valid PDF
    const pdfRes = await fetch(`${ctx!.baseUrl}/api/v1/dispatch/challans/${challan1Id}/pdf`, {
      headers: { Authorization: `Bearer ${storeSess.accessToken}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');

    // Verify commercial immutability trigger rejects commercial change even with FULFILLMENT_UPDATE
    await assert.rejects(async () => {
      await ctx!.db.execute(sql`SELECT set_config('app.so_mutation_mode', 'FULFILLMENT_UPDATE', true)`);
      await ctx!.db
        .update(schema.salesOrderItems)
        .set({ unitSellingPrice: '999.0000' })
        .where(eq(schema.salesOrderItems.id, salesOrderItemId));
    });
  });

  it('M20-A1: enforces stockStage = FINISHED_GOOD in lookups, draft validation, and final FIFO/lot issue', async () => {
    const now = new Date();
    const [so2] = await ctx!.db
      .insert(schema.salesOrderHeaders)
      .values({
        organizationId: orgId,
        customerId,
        quotationId: qtIdGlobal,
        salesOrderNumber: 'SO-2026-000011',
        currentRevisionNumber: 1,
        displayNumber: 'SO-2026-000011 R01',
        status: 'DRAFT',
        customerPoNumber: 'CPO-M20-200',
        customerPoDate: '2026-12-20',
        orderDate: '2026-12-20',
        quotationNumberSnapshot: 'QT-2026-000010',
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: 'QT-2026-000010 R01',
        quotationCalculationHashSnapshot: 'f'.repeat(64),
        customerNameSnapshot: 'Apex Engineering India Pvt Ltd',
        customerGstinSnapshot: '24AABCA9999K1Z2',
        issuerLegalNameSnapshot: 'Rollamo Precision Engineering Pvt Ltd',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        calculationHash: '2'.repeat(64),
      })
      .returning();
    const [so2Item] = await ctx!.db
      .insert(schema.salesOrderItems)
      .values({
        salesOrderId: so2!.id,
        lineNumber: 1,
        quotationId: qtIdGlobal,
        quotationItemId: qtItemIdGlobal,
        rfqId: rfqIdGlobal,
        rfqItemId: rfqItemIdGlobal,
        costingSheetId: costSheetIdGlobal,
        dfmReviewId: dfmIdGlobal,
        customerPartNumber: 'PART-M20-01',
        partName: 'Precision Forged Shaft',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-000010',
        sourceCostingNumber: 'COST-2026-000010',
        sourceCostingVersion: 1,
        sourceQuotationQty: '200.000',
        orderedQuantity: '200.000',
        unitSellingPrice: '100.0000',
        lineDiscountPct: '0.0000',
        hsnSacCode: '84831099',
        taxTreatment: 'TAXABLE',
        gstRatePct: '18.0000',
      } as never)
      .returning();
    await ctx!.db.update(schema.salesOrderHeaders).set({ status: 'PENDING_APPROVAL', submittedAt: now }).where(eq(schema.salesOrderHeaders.id, so2!.id));
    await ctx!.db.update(schema.salesOrderHeaders).set({ status: 'CONFIRMED', approvedAt: now, approvedBy: storeUserIdGlobal, confirmedAt: now }).where(eq(schema.salesOrderHeaders.id, so2!.id));

    const [lotRaw] = await ctx!.db
      .insert(schema.inventoryLots)
      .values({
        organizationId: orgId,
        itemConfigId,
        lotNumber: 'LOT-RAW-ONLY',
        stockStage: 'RAW_MATERIAL',
        qualityStatus: 'ACCEPTED',
        uom: 'NOS',
        receivedQty: '50.0000',
        availableQty: '50.0000',
        receivedAt: new Date('2026-12-01T08:00:00Z'),
        createdBy: storeUserIdGlobal,
      })
      .returning();
    const [lotWip] = await ctx!.db
      .insert(schema.inventoryLots)
      .values({
        organizationId: orgId,
        itemConfigId,
        lotNumber: 'LOT-WIP-ONLY',
        stockStage: 'WIP_COMPONENT',
        qualityStatus: 'ACCEPTED',
        uom: 'NOS',
        receivedQty: '50.0000',
        availableQty: '50.0000',
        receivedAt: new Date('2026-12-02T08:00:00Z'),
        createdBy: storeUserIdGlobal,
      })
      .returning();
    const [lotFg] = await ctx!.db
      .insert(schema.inventoryLots)
      .values({
        organizationId: orgId,
        itemConfigId,
        lotNumber: 'LOT-FG-VALID',
        stockStage: 'FINISHED_GOOD',
        qualityStatus: 'ACCEPTED',
        uom: 'NOS',
        receivedQty: '50.0000',
        availableQty: '50.0000',
        receivedAt: new Date('2026-12-05T08:00:00Z'),
        createdBy: storeUserIdGlobal,
      })
      .returning();

    // 1. Lookup exposes ONLY FINISHED_GOOD lots
    const lookups = await apiJson(ctx!.baseUrl, storeSess, 'GET', '/api/v1/dispatch/lookups');
    assert.equal(lookups.status, 200);
    const lotIds = (lookups.json.data.eligibleLots as Array<{ id: string }>).map((l) => l.id);
    assert.equal(lotIds.includes(lotRaw!.id), false);
    assert.equal(lotIds.includes(lotWip!.id), false);
    assert.equal(lotIds.includes(lotFg!.id), true);

    // 2. Direct RAW_MATERIAL and WIP_COMPONENT lot selection rejected
    const badRaw = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, requestedLotId: lotRaw!.id, quantity: '10' }],
    });
    assert.equal(badRaw.status, 409);

    const badWip = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, requestedLotId: lotWip!.id, quantity: '10' }],
    });
    assert.equal(badWip.status, 409);

    // 3. Auto-FIFO skips older RAW_MATERIAL & WIP_COMPONENT lots and allocates only LOT-FG-VALID
    const autoDraft = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, quantity: '20' }],
    });
    assert.equal(autoDraft.status, 201);
    const autoDisp = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${autoDraft.json.data.header.id}/dispatch`,
      {},
    );
    assert.equal(autoDisp.status, 200);
    assert.equal(autoDisp.json.data.lotAllocations.length, 1);
    assert.equal(autoDisp.json.data.lotAllocations[0].inventoryLotId, lotFg!.id);

    // 4. Lot stage mutated to WIP_COMPONENT after DRAFT creation is blocked at finalization
    const stageChangeDraft = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, requestedLotId: lotFg!.id, quantity: '10' }],
    });
    assert.equal(stageChangeDraft.status, 201);
    await ctx!.db
      .update(schema.inventoryLots)
      .set({ stockStage: 'WIP_COMPONENT' })
      .where(eq(schema.inventoryLots.id, lotFg!.id));
    const stageChangeDisp = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${stageChangeDraft.json.data.header.id}/dispatch`,
      {},
    );
    assert.equal(stageChangeDisp.status, 409);

    // Restore FG stage for subsequent test
    await ctx!.db
      .update(schema.inventoryLots)
      .set({ stockStage: 'FINISHED_GOOD' })
      .where(eq(schema.inventoryLots.id, lotFg!.id));
  });

  it('M20-A2: enforces QC lot binding, partial consumption, concurrency, cancellation, and post-revocation HOLD', async () => {
    const [so2] = await ctx!.db
      .select()
      .from(schema.salesOrderHeaders)
      .where(eq(schema.salesOrderHeaders.salesOrderNumber, 'SO-2026-000011'))
      .limit(1);
    const [so2Item] = await ctx!.db
      .select()
      .from(schema.salesOrderItems)
      .where(eq(schema.salesOrderItems.salesOrderId, so2!.id))
      .limit(1);

    const [lotQcA] = await ctx!.db
      .insert(schema.inventoryLots)
      .values({
        organizationId: orgId,
        itemConfigId,
        lotNumber: 'LOT-QC-A',
        stockStage: 'FINISHED_GOOD',
        qualityStatus: 'ACCEPTED',
        uom: 'NOS',
        receivedQty: '60.0000',
        availableQty: '60.0000',
        receivedAt: new Date('2026-12-12T08:00:00Z'),
        createdBy: storeUserIdGlobal,
      })
      .returning();
    const [lotQcB] = await ctx!.db
      .insert(schema.inventoryLots)
      .values({
        organizationId: orgId,
        itemConfigId,
        lotNumber: 'LOT-QC-B',
        stockStage: 'FINISHED_GOOD',
        qualityStatus: 'ACCEPTED',
        uom: 'NOS',
        receivedQty: '60.0000',
        availableQty: '60.0000',
        receivedAt: new Date('2026-12-13T08:00:00Z'),
        createdBy: storeUserIdGlobal,
      })
      .returning();

    const [qcWo] = await ctx!.db
      .insert(schema.qcProductionWorkOrders)
      .values({
        organizationId: orgId,
        workOrderNumber: 'WO-QC-M20-01',
        partId: partIdGlobal,
        partNumberSnapshot: 'PART-M20-01',
        partDescriptionSnapshot: 'Precision Forged Shaft',
        uom: 'NOS',
        plannedQty: '50.000',
        createdBy: storeUserIdGlobal,
      })
      .returning();
    const [qcPhase] = await ctx!.db
      .insert(schema.qcProductionPhases)
      .values({
        organizationId: orgId,
        workOrderId: qcWo!.id,
        phaseNumber: 10,
        phaseCode: 'FINAL',
        phaseName: 'Final Inspection',
        isFinalPhase: true,
        isQcRequired: true,
        status: 'AWAITING_QC',
      })
      .returning();
    const [qcInsp] = await ctx!.db
      .insert(schema.qualityInspections)
      .values({
        organizationId: orgId,
        inspectionNumber: 'INSP-QC-M20-01',
        inspectionType: 'PHASE_GATE',
        checkpointType: 'FINAL_CMM',
        status: 'PENDING',
        workOrderId: qcWo!.id,
        phaseId: qcPhase!.id,
        partId: partIdGlobal,
        inspectedQty: '50.000',
        acceptedQty: '50.000',
        autoEvaluationResult: 'INCOMPLETE',
        inspectorUserId: storeUserIdGlobal,
      })
      .returning();
    const nowQc = new Date();
    await ctx!.db
      .update(schema.qualityInspections)
      .set({ status: 'IN_PROGRESS', autoEvaluationResult: 'PASS' })
      .where(eq(schema.qualityInspections.id, qcInsp!.id));
    await ctx!.db
      .update(schema.qualityInspections)
      .set({ status: 'SUBMITTED', submittedByUserId: storeUserIdGlobal, submittedAt: nowQc })
      .where(eq(schema.qualityInspections.id, qcInsp!.id));
    await ctx!.db
      .update(schema.qualityInspections)
      .set({
        status: 'PASSED',
        approvedByUserId: adminUserIdGlobal,
        approvedAt: nowQc,
      })
      .where(eq(schema.qualityInspections.id, qcInsp!.id));
    const [elig] = await ctx!.db
      .insert(schema.qcFinishedGoodsEligibility)
      .values({
        organizationId: orgId,
        workOrderId: qcWo!.id,
        finalInspectionId: qcInsp!.id,
        inventoryLotId: lotQcA!.id,
        eligibleQty: '50.000',
        dispatchedQty: '0.000',
        status: 'ELIGIBLE',
        verifiedByUserId: storeUserIdGlobal,
      })
      .returning();

    // 1. Eligibility for lotQcA cannot authorize lotQcB
    const wrongLot = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [
        {
          salesOrderItemId: so2Item!.id,
          itemConfigId,
          requestedLotId: lotQcB!.id,
          qcEligibilityId: elig!.id,
          quantity: '10',
        },
      ],
    });
    assert.equal(wrongLot.status, 409);

    // 2. Partial dispatch of 30 units keeps status ELIGIBLE with dispatchedQty = 30.000
    const d1 = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, qcEligibilityId: elig!.id, quantity: '30' }],
    });
    assert.equal(d1.status, 201);
    const disp1 = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${d1.json.data.header.id}/dispatch`,
      {},
    );
    assert.equal(disp1.status, 200);
    assert.equal(disp1.json.data.lotAllocations[0].inventoryLotId, lotQcA!.id);
    const [eligAfter1] = await ctx!.db
      .select()
      .from(schema.qcFinishedGoodsEligibility)
      .where(eq(schema.qcFinishedGoodsEligibility.id, elig!.id));
    assert.equal(eligAfter1!.dispatchedQty, '30.000');
    assert.equal(eligAfter1!.status, 'ELIGIBLE');

    // 3. Concurrent challans each requesting remaining 20 units -> strictly ONE succeeds (200) and ONE fails (409)
    const cA = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, qcEligibilityId: elig!.id, quantity: '20' }],
    });
    const cB = await apiJson(ctx!.baseUrl, storeSess, 'POST', '/api/v1/dispatch/challans', {
      salesOrderId: so2!.id,
      challanDate: '2026-12-30',
      lines: [{ salesOrderItemId: so2Item!.id, itemConfigId, qcEligibilityId: elig!.id, quantity: '20' }],
    });
    assert.equal(cA.status, 201);
    assert.equal(cB.status, 201);
    const [rA, rB] = await Promise.all([
      apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/dispatch/challans/${cA.json.data.header.id}/dispatch`, {}),
      apiJson(ctx!.baseUrl, storeSess, 'POST', `/api/v1/dispatch/challans/${cB.json.data.header.id}/dispatch`, {}),
    ]);
    const sorted = [rA.status, rB.status].sort((x, y) => x - y);
    assert.deepEqual(sorted, [200, 409]);

    const winnerId = rA.status === 200 ? cA.json.data.header.id : cB.json.data.header.id;
    const [eligExhausted] = await ctx!.db
      .select()
      .from(schema.qcFinishedGoodsEligibility)
      .where(eq(schema.qcFinishedGoodsEligibility.id, elig!.id));
    assert.equal(eligExhausted!.dispatchedQty, '50.000');
    assert.equal(eligExhausted!.status, 'DISPATCHED');

    // 4. Cancel winner challan -> restores 20 units and transitions DISPATCHED -> ELIGIBLE; duplicate cancel -> 409
    const cancelWin = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${winnerId}/cancel`,
      { reason: 'Customer deferred second lot' },
    );
    assert.equal(cancelWin.status, 200);
    const dupCancel = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${winnerId}/cancel`,
      { reason: 'Duplicate cancel attempt' },
    );
    assert.equal(dupCancel.status, 409);

    const [eligRestored] = await ctx!.db
      .select()
      .from(schema.qcFinishedGoodsEligibility)
      .where(eq(schema.qcFinishedGoodsEligibility.id, elig!.id));
    assert.equal(eligRestored!.dispatchedQty, '30.000');
    assert.equal(eligRestored!.status, 'ELIGIBLE');

    // 5. If QC places eligibility on HOLD after dispatch, cancelling d1 restores stock/qty but keeps status = HOLD
    await ctx!.db
      .update(schema.qcFinishedGoodsEligibility)
      .set({ status: 'HOLD' })
      .where(eq(schema.qcFinishedGoodsEligibility.id, elig!.id));
    const cancelD1 = await apiJson(
      ctx!.baseUrl,
      storeSess,
      'POST',
      `/api/v1/dispatch/challans/${d1.json.data.header.id}/cancel`,
      { reason: 'QC hold placed post-dispatch' },
    );
    assert.equal(cancelD1.status, 200);
    const [eligHeld] = await ctx!.db
      .select()
      .from(schema.qcFinishedGoodsEligibility)
      .where(eq(schema.qcFinishedGoodsEligibility.id, elig!.id));
    assert.equal(eligHeld!.dispatchedQty, '0.000');
    assert.equal(eligHeld!.status, 'HOLD');
  });
});
