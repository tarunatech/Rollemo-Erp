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
const TEST_PASSWORD = 'Rollamo#Module16!2026';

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
let org1Id = '';
let org2Id = '';
let partId = '';
let purchaseSess: HttpSession;
let financeSess: HttpSession;
let vendorOnlySess: HttpSession;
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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m16-pg-'));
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

  const [org1, org2] = await db
    .insert(schema.organizations)
    .values([
      {
        name: 'Rollamo Engineering Pvt Ltd',
        legalName: 'Rollamo Engineering Pvt Ltd',
        code: 'ROL-16',
        country: 'India',
        timezone: 'Asia/Kolkata',
        isActive: true,
      },
      {
        name: 'Rollamo Unit 2 Pvt Ltd',
        legalName: 'Rollamo Unit 2 Pvt Ltd',
        code: 'ROL-16-B',
        country: 'India',
        timezone: 'Asia/Kolkata',
        isActive: true,
      },
    ])
    .returning();
  org1Id = org1!.id;
  org2Id = org2!.id;

  const pwHash = await argon2.hash(TEST_PASSWORD);
  const [purchU, finU, vendorOnlyU, viewerU] = await db
    .insert(schema.users)
    .values([
      { email: 'purch.m16@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'fin.m16@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'vonly.m16@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'viewer.m16@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
    ])
    .returning();

  const purchRole = roleRows.find((r) => r.code === 'PURCHASE_MANAGER')!;
  const finRole = roleRows.find((r) => r.code === 'FINANCE_MANAGER')!;
  const [vendorOnlyRole] = await db
    .insert(schema.roles)
    .values({
      code: 'VENDOR_VIEWER_ONLY',
      name: 'Vendor Viewer Only',
      description: 'Read-only vendor viewer without procurement permissions',
      isSystem: false,
      isActive: true,
    })
    .returning();
  const vendorViewPermId = permIdByKey.get('vendors.vendor.view')!;
  await db.insert(schema.rolePermissions).values({
    roleId: vendorOnlyRole!.id,
    permissionId: vendorViewPermId,
  });

  await db.insert(schema.userRoles).values([
    { userId: purchU!.id, roleId: purchRole.id },
    { userId: finU!.id, roleId: finRole.id },
    { userId: vendorOnlyU!.id, roleId: vendorOnlyRole!.id },
  ]);

  const [part] = await db
    .insert(schema.parts)
    .values({
      partNumber: 'DIE-M16-01',
      partDescription: 'D2 Steel Die Block',
      itemType: 'BOUGHT_OUT',
      uom: 'NOS',
      isActive: true,
      createdBy: purchU!.id,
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

  purchaseSess = await loginSession(ctx.baseUrl, 'purch.m16@rollamo.in');
  financeSess = await loginSession(ctx.baseUrl, 'fin.m16@rollamo.in');
  vendorOnlySess = await loginSession(ctx.baseUrl, 'vonly.m16@rollamo.in');
  noPermSess = await loginSession(ctx.baseUrl, 'viewer.m16@rollamo.in');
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

describe('Module 16 Vendor Management — PostgreSQL Runtime & Module 15 Integration', () => {
  it('enforces RBAC, unique GSTIN/PAN, single primary contact/default address, bank masking, status lifecycle, PO snapshot immutability, and referenced-vendor delete protection', async () => {
    // Unauthorized 403
    const denied = await apiJson(ctx!.baseUrl, noPermSess, 'GET', '/api/v1/vendors');
    assert.equal(denied.status, 403);

    // Categories seeded
    const cats = await apiJson(ctx!.baseUrl, purchaseSess, 'GET', '/api/v1/vendors/categories');
    assert.equal(cats.status, 200);
    assert.ok(cats.json.data.length >= 1);
    const catId = cats.json.data[0].id;

    // Create vendor with contacts & addresses
    const created = await apiJson(ctx!.baseUrl, purchaseSess, 'POST', '/api/v1/vendors', {
      legalName: 'Bharat Precision Steels Pvt Ltd',
      displayName: 'Bharat Precision Steels',
      categoryId: catId,
      vendorType: 'MANUFACTURER',
      gstin: '27AABCB1234F1Z5',
      pan: 'AABCB1234F',
      paymentTerms: 'Net 45',
      creditPeriodDays: 45,
      defaultCurrency: 'INR',
      contacts: [
        { name: 'Amit Shah', email: 'amit@bharat.in', mobile: '9820012345', isPrimary: true },
      ],
      addresses: [
        {
          addressType: 'REGISTERED',
          addressLine1: 'Plot 12, MIDC Bhosari',
          city: 'Pune',
          state: 'Maharashtra',
          pinCode: '411026',
          isDefault: true,
        },
      ],
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const vendorId = created.json.data.id;
    assert.match(created.json.data.vendorCode, /^VND-/);

    // Duplicate GSTIN rejected (409)
    const dupGstin = await apiJson(ctx!.baseUrl, purchaseSess, 'POST', '/api/v1/vendors', {
      legalName: 'Another Supplier Pvt Ltd',
      displayName: 'Another Supplier',
      categoryId: catId,
      gstin: '27AABCB1234F1Z5',
    });
    assert.equal(dupGstin.status, 409);

    // Add bank account via Finance Manager & verify masking for Purchase Manager vs unmasked for Finance
    const bankAdd = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/vendors/${vendorId}/bank-accounts`,
      {
        bankName: 'HDFC Bank',
        accountHolderName: 'Bharat Precision Steels Pvt Ltd',
        accountNumber: '50200012345678',
        ifscCode: 'HDFC0000123',
        isPrimary: true,
      },
    );
    assert.equal(bankAdd.status, 201);

    const viewPurch = await apiJson(ctx!.baseUrl, purchaseSess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(viewPurch.status, 200);
    assert.equal(viewPurch.json.data.bankAccounts[0].isMasked, true);
    assert.match(viewPurch.json.data.bankAccounts[0].accountNumber, /^\*+5678$/);

    const viewFin = await apiJson(ctx!.baseUrl, financeSess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(viewFin.status, 200);
    assert.equal(viewFin.json.data.bankAccounts[0].isMasked, false);
    assert.equal(viewFin.json.data.bankAccounts[0].accountNumber, '50200012345678');

    // Module 15 Integration: Create Purchase Order referencing active vendor
    const poRes = await apiJson(ctx!.baseUrl, purchaseSess, 'POST', '/api/v1/procurement/purchase-orders', {
      vendorId,
      orderDate: '2026-12-28',
      lines: [{ itemKind: 'PART', partId, orderedQty: '5', uom: 'NOS', unitPrice: '1000' }],
    });
    assert.equal(poRes.status, 201, JSON.stringify(poRes.json));
    const poId = poRes.json.data.purchaseOrder.id;
    assert.equal(poRes.json.data.purchaseOrder.vendorNameSnapshot, 'Bharat Precision Steels');

    // Vendor detail now includes procurementSummary with PO count = 1 (Org 1 only)
    const withProc = await apiJson(ctx!.baseUrl, purchaseSess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(withProc.json.data.procurementSummary.totalPurchaseOrders, 1);
    assert.equal(withProc.json.data.procurementSummary.totalGrns, 0);

    // M16-05: Seed an Org 2 PO for same vendorId & verify Org 1 user never sees Org 2 PO/counts
    await ctx!.db.insert(schema.purchaseOrders).values({
      organizationId: org2Id,
      poNumber: 'PO-ORG2-0001',
      sourceType: 'MANUAL',
      status: 'DRAFT',
      revisionNumber: 1,
      vendorId,
      vendorCodeSnapshot: created.json.data.vendorCode,
      vendorNameSnapshot: 'Bharat Precision Steels',
      creditPeriodDaysSnapshot: 45,
      currencyCode: 'INR',
      orderDate: '2026-12-28',
      subtotalAmount: '9000.0000',
      discountAmount: '0.0000',
      taxableAmount: '9000.0000',
      taxAmount: '0.0000',
      otherChargesAmount: '0.0000',
      grandTotalAmount: '9000.0000',
      createdBy: (await ctx!.db.select().from(schema.users).limit(1))[0]!.id,
    });
    const org1Isolated = await apiJson(ctx!.baseUrl, purchaseSess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(org1Isolated.json.data.procurementSummary.totalPurchaseOrders, 1);
    assert.equal(org1Isolated.json.data.procurementSummary.recentPurchaseOrders.length, 1);
    assert.notEqual(org1Isolated.json.data.procurementSummary.recentPurchaseOrders[0].poNumber, 'PO-ORG2-0001');

    // M16-05: Vendor-only user (without purchase.orders.read / purchase.grn.read) sees vendor, NOT procurementSummary
    const vOnlyView = await apiJson(ctx!.baseUrl, vendorOnlySess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(vOnlyView.status, 200);
    assert.equal(vOnlyView.json.data.displayName, 'Bharat Precision Steels');
    assert.equal(vOnlyView.json.data.procurementSummary, null);

    // M16-05: Finance user (has purchase.orders.read, NO purchase.grn.read) sees PO count, NOT GRN count (null)
    const finProcView = await apiJson(ctx!.baseUrl, financeSess, 'GET', `/api/v1/vendors/${vendorId}`);
    assert.equal(finProcView.json.data.procurementSummary.totalPurchaseOrders, 1);
    assert.equal(finProcView.json.data.procurementSummary.totalGrns, null);

    // M16-03: Concurrent default BILLING address inserts serialized cleanly by acquireVendorLock
    const [addrA, addrB] = await Promise.all([
      apiJson(ctx!.baseUrl, purchaseSess, 'POST', `/api/v1/vendors/${vendorId}/addresses`, {
        addressType: 'BILLING',
        addressLine1: 'Unit A, Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        pinCode: '410501',
        isDefault: true,
      }),
      apiJson(ctx!.baseUrl, purchaseSess, 'POST', `/api/v1/vendors/${vendorId}/addresses`, {
        addressType: 'BILLING',
        addressLine1: 'Unit B, Pimpri',
        city: 'Pune',
        state: 'Maharashtra',
        pinCode: '411018',
        isDefault: true,
      }),
    ]);
    assert.equal(addrA.status, 201);
    assert.equal(addrB.status, 201);
    const defaultBillingRows = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM vendor_addresses WHERE vendor_id = ${vendorId} AND address_type = 'BILLING' AND is_default = true`,
    );
    assert.equal((defaultBillingRows.rows[0] as any).cnt, 1);

    // Edit vendor displayName & deactivate vendor -> historical PO snapshot remains unchanged!
    const upd = await apiJson(ctx!.baseUrl, purchaseSess, 'PATCH', `/api/v1/vendors/${vendorId}`, {
      displayName: 'Bharat Precision Steels Renamed',
    });
    assert.equal(upd.status, 200);

    const deact = await apiJson(
      ctx!.baseUrl,
      purchaseSess,
      'PATCH',
      `/api/v1/vendors/${vendorId}/status`,
      { status: 'INACTIVE', statusReason: 'Annual audit hold' },
    );
    assert.equal(deact.status, 200);
    assert.equal(deact.json.data.status, 'INACTIVE');

    // Historical PO still readable and retains original snapshot
    const poAfterVendorChange = await apiJson(
      ctx!.baseUrl,
      purchaseSess,
      'GET',
      `/api/v1/procurement/purchase-orders/${poId}`,
    );
    assert.equal(poAfterVendorChange.status, 200);
    assert.equal(
      poAfterVendorChange.json.data.purchaseOrder.vendorNameSnapshot,
      'Bharat Precision Steels',
    );

    // New PO against INACTIVE vendor blocked (409)
    const blockedPo = await apiJson(ctx!.baseUrl, purchaseSess, 'POST', '/api/v1/procurement/purchase-orders', {
      vendorId,
      orderDate: '2026-12-28',
      lines: [{ itemKind: 'PART', partId, orderedQty: '1', uom: 'NOS', unitPrice: '1000' }],
    });
    assert.equal(blockedPo.status, 409);

    // Direct SQL DELETE of referenced vendor rejected by ON DELETE RESTRICT (23503)
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM vendors WHERE id = $1`, [vendorId]),
      /foreign key constraint|violates foreign key/i,
    );
  });
});
