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
const TEST_PASSWORD = 'Rollamo#Module1!2026';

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

async function apiGetJson(baseUrl: string, session: HttpSession | null, routePath: string) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method: 'GET',
    headers: session ? authHeaders(session) : { Origin: TEST_ORIGIN },
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m1-pg-'));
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

  const [{ createApp }, { closeDatabasePool }] = await Promise.all([
    import('../app.js'),
    import('../database/index.js'),
  ]);

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');

  ctx = {
    baseTempDir,
    pgDir,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl: `http://127.0.0.1:${address.port}`,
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
    // ignore
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

async function seedRoleUser(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
  customPerms?: string[],
) {
  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email: email.toLowerCase(), passwordHash, status: 'ACTIVE' })
    .returning();

  let [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, roleCode)).limit(1);
  if (!role && customPerms) {
    [role] = await db
      .insert(schema.roles)
      .values({ code: roleCode, name: roleCode, isSystem: false, isActive: true })
      .returning();
    const perms = await db.select().from(schema.permissions);
    const idByKey = new Map(perms.map((p) => [p.key, p.id]));
    const pids = customPerms.map((k) => idByKey.get(k)).filter((id): id is string => Boolean(id));
    if (pids.length > 0) {
      await db
        .insert(schema.rolePermissions)
        .values(pids.map((permissionId) => ({ roleId: role.id, permissionId })));
    }
  }
  assert(role);
  await db.insert(schema.userRoles).values({
    userId: user.id,
    roleId: role.id,
    assignedBy: user.id,
  });
  return user;
}

describe('Module 1 — Dashboard & Executive Cockpit (PostgreSQL Runtime)', () => {
  it('enforces authentication, dashboard.overview.read RBAC, and date validation', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;

    const unauthRes = await apiGetJson(baseUrl, null, '/api/v1/dashboard/cockpit');
    assert.equal(unauthRes.status, 401);

    await seedRoleUser(db, 'no-dash@rollamo.in', 'NO_DASH_ROLE', ['crm.customers.read']);
    const noDashSession = await loginSession(baseUrl, 'no-dash@rollamo.in', TEST_PASSWORD);
    const deniedRes = await apiGetJson(baseUrl, noDashSession, '/api/v1/dashboard/cockpit');
    assert.equal(deniedRes.status, 403);

    await seedRoleUser(db, 'sa-m1@rollamo.in', 'SUPER_ADMIN');
    const saSession = await loginSession(baseUrl, 'sa-m1@rollamo.in', TEST_PASSWORD);

    // Explicit "false" query string must coerce to false and succeed (not coerce via JS truthiness)
    const falseFlagRes = await apiGetJson(
      baseUrl,
      saSession,
      '/api/v1/dashboard/cockpit?comparePreviousPeriod=false',
    );
    assert.equal(falseFlagRes.status, 200);
    assert.equal(falseFlagRes.json.data.appliedFilters.comparePreviousPeriod, false);

    const badRange = await apiGetJson(
      baseUrl,
      saSession,
      '/api/v1/dashboard/cockpit?dateFrom=2026-12-20&dateTo=2026-12-10',
    );
    assert.equal(badRange.status, 400);

    const missingCompareDate = await apiGetJson(
      baseUrl,
      saSession,
      '/api/v1/dashboard/cockpit?comparePreviousPeriod=true&dateFrom=2026-12-01',
    );
    assert.equal(missingCompareDate.status, 400);
  });

  it('computes verified SUPER_ADMIN executive KPIs with org isolation, non-fabricated pending modules, and comparison deltas', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;
    const saSession = await loginSession(baseUrl, 'sa-m1@rollamo.in', TEST_PASSWORD);
    const [saUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'sa-m1@rollamo.in'))
      .limit(1);

    // Seed primary and secondary orgs (to verify org isolation)
    const [primaryOrg] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Die & Tool',
        legalName: 'Rollamo Die & Tool Pvt. Ltd.',
        code: 'ROLLAMO-MAIN',
        country: 'India',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    const [otherOrg] = await db
      .insert(schema.organizations)
      .values({
        name: 'Other Org Entity',
        legalName: 'Other Org Pvt. Ltd.',
        code: 'OTHER-ORG',
        country: 'India',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    // Seed 2 customers
    const [cust1, cust2] = await db
      .insert(schema.customers)
      .values([
        { customerCode: 'CUST-M1-01', name: 'Apex Automotive', isActive: true, createdBy: saUser.id },
        { customerCode: 'CUST-M1-02', name: 'Precision Gears', isActive: true, createdBy: saUser.id },
      ])
      .returning();

    // Seed 2 enquiries (1 NEW, 1 RFQ_CREATED), 1 open RFQ + 1 rfq_item
    const [enq1, enq2] = await db
      .insert(schema.enquiries)
      .values([
        {
          enquiryNumber: 'ENQ-M1-001',
          customerId: cust1.id,
          subject: 'New housing bracket',
          status: 'NEW',
          receivedAt: new Date('2026-12-10T10:00:00Z'),
          createdBy: saUser.id,
        },
        {
          enquiryNumber: 'ENQ-M1-002',
          customerId: cust1.id,
          subject: 'Shaft flange',
          status: 'RFQ_CREATED',
          receivedAt: new Date('2026-12-12T10:00:00Z'),
          createdBy: saUser.id,
        },
      ])
      .returning();

    const [rfq1] = await db
      .insert(schema.rfqs)
      .values({
        rfqNumber: 'RFQ-M1-001',
        customerId: cust1.id,
        enquiryId: enq2.id,
        status: 'UNDER_REVIEW',
        rfqDate: new Date('2026-12-12T11:00:00Z'),
        createdBy: saUser.id,
      })
      .returning();
    void enq1;

    const [rfqItem1] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq1.id,
        lineNumber: 1,
        customerPartNumber: 'CP-M1-01',
        partName: 'Flange Body',
        quantity: '100.000',
        uom: 'NOS',
      })
      .returning();

    // Seed DFM reviews (1 IN_REVIEW assigned to saUser, 1 APPROVED in cycle 2)
    const nowTs = new Date('2026-12-13T12:00:00Z');
    const [dfmPending, dfmApproved] = await db
      .insert(schema.dfmReviews)
      .values([
        {
          dfmNumber: 'DFM-M1-001',
          rfqId: rfq1.id,
          rfqItemId: rfqItem1.id,
          reviewCycleNumber: 1,
          status: 'IN_REVIEW',
          assignedEngineerId: saUser.id,
          createdAt: new Date('2026-12-12T12:00:00Z'),
          createdBy: saUser.id,
        },
        {
          dfmNumber: 'DFM-M1-002',
          rfqId: rfq1.id,
          rfqItemId: rfqItem1.id,
          reviewCycleNumber: 2,
          status: 'APPROVED',
          assignedEngineerId: saUser.id,
          feasibilityOutcome: 'FEASIBLE',
          noDrawingWaiverReason: 'Existing customer print approved by engineering',
          submittedAt: nowTs,
          submittedBy: saUser.id,
          approvedAt: nowTs,
          approvedBy: saUser.id,
          createdAt: nowTs,
          createdBy: saUser.id,
        },
      ])
      .returning();
    void dfmPending;

    // Seed Costing sheet (APPROVED)
    const [costing1] = await db
      .insert(schema.costingSheets)
      .values({
        costingNumber: 'COST-M1-001',
        rfqId: rfq1.id,
        rfqItemId: rfqItem1.id,
        dfmReviewId: dfmApproved.id,
        versionNumber: 1,
        status: 'APPROVED',
        baseQuantity: '100.000',
        unitOfMeasure: 'NOS',
        engineeringSnapshotJson: {
          dfmReviewId: dfmApproved.id,
          dfmNumber: dfmApproved.dfmNumber,
          reviewCycleNumber: 2,
          feasibilityOutcome: 'FEASIBLE',
          riskLevel: 'LOW',
          recommendedMaterial: 'EN19',
          recommendedProcess: 'CNC Turning',
          recommendedToolingType: null,
          surfaceTreatment: null,
          machineClass: null,
          cavityCount: null,
          cycleTimeEstimateSec: null,
          subcontractingRequired: false,
          conditionsSummary: null,
          technicalNotes: null,
          noDrawingWaiverReason: 'Existing customer print approved by engineering',
          targetRevisionId: null,
          revisionCode: null,
          revisionNumber: null,
          drawingType: null,
          documentId: null,
          capturedAt: '2026-12-13T12:00:00Z',
        },
        calculationHash: 'a'.repeat(64),
        calculatedAt: new Date('2026-12-13T13:00:00Z'),
        submittedAt: new Date('2026-12-13T13:30:00Z'),
        approvedAt: new Date('2026-12-13T14:00:00Z'),
        approvedBy: saUser.id,
        createdAt: new Date('2026-12-13T14:00:00Z'),
        createdBy: saUser.id,
      })
      .returning();
    void costing1;

    // Seed Quotations: 1 ISSUED (50,000 INR), 1 ACCEPTED converted to SO (100,000 INR)
    const [, quoteAccepted, quoteOtherOrg] = await db
      .insert(schema.quotationHeaders)
      .values([
        {
          organizationId: primaryOrg.id,
          customerId: cust2.id,
          quotationNumber: 'QTN-M1-001',
          revisionNumber: 1,
          displayNumber: 'QTN-M1-001-R1',
          status: 'ISSUED',
          issueDate: '2026-12-14',
          validUntil: '2027-01-13',
          issuedAt: new Date('2026-12-14T10:00:00Z'),
          customerNameSnapshot: 'Precision Gears',
          issuerLegalNameSnapshot: primaryOrg.legalName,
          grandTotal: '50000.0000',
          exchangeRateToInr: '1.000000',
          calculationHash: 'b'.repeat(64),
          createdAt: new Date('2026-12-14T10:00:00Z'),
          createdBy: saUser.id,
        },
        {
          organizationId: primaryOrg.id,
          customerId: cust1.id,
          quotationNumber: 'QTN-M1-002',
          revisionNumber: 1,
          displayNumber: 'QTN-M1-002-R1',
          status: 'ACCEPTED',
          issueDate: '2026-12-15',
          validUntil: '2027-01-14',
          issuedAt: new Date('2026-12-15T09:00:00Z'),
          acceptedAt: new Date('2026-12-15T10:00:00Z'),
          customerNameSnapshot: 'Apex Automotive',
          issuerLegalNameSnapshot: primaryOrg.legalName,
          grandTotal: '100000.0000',
          exchangeRateToInr: '1.000000',
          calculationHash: 'c'.repeat(64),
          createdAt: new Date('2026-12-15T10:00:00Z'),
          createdBy: saUser.id,
        },
        {
          organizationId: otherOrg.id,
          customerId: cust2.id,
          quotationNumber: 'QTN-OTHER-001',
          revisionNumber: 1,
          displayNumber: 'QTN-OTHER-001-R1',
          status: 'ACCEPTED',
          issueDate: '2026-12-15',
          validUntil: '2027-01-14',
          issuedAt: new Date('2026-12-15T09:00:00Z'),
          acceptedAt: new Date('2026-12-15T10:00:00Z'),
          customerNameSnapshot: 'Precision Gears',
          issuerLegalNameSnapshot: otherOrg.legalName,
          grandTotal: '999999.0000',
          exchangeRateToInr: '1.000000',
          calculationHash: 'd'.repeat(64),
          createdAt: new Date('2026-12-15T10:00:00Z'),
          createdBy: saUser.id,
        },
      ])
      .returning();

    // Seed Confirmed Sales Orders: 1 primary org (100,000 INR) + 1 other org (999,999 INR — must be isolated out!)
    const soConfirmedAt = new Date('2026-12-15T12:00:00Z');
    await db.insert(schema.salesOrderHeaders).values([
      {
        organizationId: primaryOrg.id,
        customerId: cust1.id,
        quotationId: quoteAccepted.id,
        salesOrderNumber: 'SO-M1-001',
        currentRevisionNumber: 1,
        displayNumber: 'SO-M1-001-R1',
        status: 'CONFIRMED',
        orderDate: '2026-12-15',
        customerPoNumber: 'PO-APEX-001',
        customerPoDate: '2026-12-15',
        submittedAt: soConfirmedAt,
        approvedAt: soConfirmedAt,
        confirmedAt: soConfirmedAt,
        quotationNumberSnapshot: quoteAccepted.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: quoteAccepted.displayNumber,
        quotationCalculationHashSnapshot: 'c'.repeat(64),
        customerNameSnapshot: 'Apex Automotive',
        issuerLegalNameSnapshot: primaryOrg.legalName,
        grandTotal: '100000.0000',
        exchangeRateToInr: '1.000000',
        calculationHash: 'e'.repeat(64),
        createdBy: saUser.id,
      },
      {
        organizationId: otherOrg.id,
        customerId: cust2.id,
        quotationId: quoteOtherOrg.id,
        salesOrderNumber: 'SO-OTHER-001',
        currentRevisionNumber: 1,
        displayNumber: 'SO-OTHER-001-R1',
        status: 'CONFIRMED',
        orderDate: '2026-12-15',
        customerPoNumber: 'PO-OTHER-001',
        customerPoDate: '2026-12-15',
        submittedAt: soConfirmedAt,
        approvedAt: soConfirmedAt,
        confirmedAt: soConfirmedAt,
        quotationNumberSnapshot: quoteOtherOrg.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: quoteOtherOrg.displayNumber,
        quotationCalculationHashSnapshot: 'd'.repeat(64),
        customerNameSnapshot: 'Precision Gears',
        issuerLegalNameSnapshot: otherOrg.legalName,
        grandTotal: '999999.0000',
        exchangeRateToInr: '1.000000',
        calculationHash: 'f'.repeat(64),
        createdBy: saUser.id,
      },
    ]);

    // Use pre-seeded Machine category + seed Machine + Maintenance hold + overdue PM
    const [mCat] = await db
      .select()
      .from(schema.machineCategories)
      .where(eq(schema.machineCategories.code, 'CNC_TURNING'))
      .limit(1);
    assert(mCat);
    const [machine1] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'MC-M1-01',
        machineName: 'CNC Lathe #1',
        categoryId: mCat.id,
        status: 'BREAKDOWN',
        isActive: true,
        createdBy: saUser.id,
      })
      .returning();
    await db.insert(schema.machineMaintenancePlans).values({
      planCode: 'PM-M1-01',
      planName: 'Monthly Spindle Inspection',
      maintenanceCategory: 'PREVENTIVE',
      machineId: machine1.id,
      recurrenceUnit: 'MONTHLY',
      intervalValue: 1,
      anchorDate: '2025-01-01',
      nextNominalDate: '2025-02-01',
      nextDueDate: '2025-02-01',
      leadTimeDays: 3,
      isActive: true,
      createdBy: saUser.id,
    });
    await db.insert(schema.machineMaintenanceOrders).values({
      ticketNumber: 'MNT-M1-001',
      machineId: machine1.id,
      maintenanceType: 'CORRECTIVE',
      severity: 'HIGH',
      status: 'REPORTED',
      title: 'Spindle fault',
      blockingHoldActive: true,
      downtimeMinutes: 45,
      reportedAt: new Date('2026-12-16T08:00:00Z'),
      reportedByUserId: saUser.id,
    });

    // Use existing or seed Vendor category + Vendor + Raw Material + NEEDS_REVIEW supplier link
    await db
      .insert(schema.vendorCategories)
      .values({ code: 'RAW_MATERIAL', name: 'Raw Material' })
      .onConflictDoNothing();
    const [vCat] = await db.select().from(schema.vendorCategories).limit(1);
    assert(vCat);
    const [vendor1] = await db
      .insert(schema.vendors)
      .values({
        vendorCode: 'VND-M1-01',
        legalName: 'Bharat Alloys Pvt. Ltd.',
        displayName: 'Bharat Alloys',
        categoryId: vCat.id,
        vendorType: 'MANUFACTURER',
        status: 'ACTIVE',
        createdBy: saUser.id,
      })
      .returning();
    void vendor1;
    const [rm1] = await db
      .insert(schema.rawMaterials)
      .values({
        materialGrade: 'EN19',
        materialNumber: 'RM-M1-01',
        isActive: true,
        createdBy: saUser.id,
      })
      .returning();
    await db.insert(schema.rawMaterialSuppliers).values({
      rawMaterialId: rm1.id,
      rawSupplierText: 'Unmapped Alloy Trader',
      matchStatus: 'NEEDS_REVIEW',
      isActive: true,
    });

    const cockpitRes = await apiGetJson(
      baseUrl,
      saSession,
      '/api/v1/dashboard/cockpit?dateFrom=2026-12-01&dateTo=2026-12-31&comparePreviousPeriod=true',
    );
    assert.equal(cockpitRes.status, 200);
    const data = cockpitRes.json.data;

    assert.equal(data.isSuperAdmin, true);
    assert.equal(data.diagnosticsAuthorized, true);
    assert.equal(data.organizationName, 'Rollamo Die & Tool');
    assert.equal(data.appliedFilters.comparePreviousPeriod, true);

    const kpiVal = (list: Array<{ key: string; value: number }>, key: string) =>
      list.find((k) => k.key === key)?.value;

    // Commercial accuracy & primary-org isolation (999,999 from OTHER-ORG & 50,000 open quote must NOT be in confirmed sales)
    assert.equal(kpiVal(data.commercial.kpis, 'active_customers'), 2);
    assert.equal(kpiVal(data.commercial.kpis, 'new_enquiries'), 1);
    assert.equal(kpiVal(data.commercial.kpis, 'open_rfqs'), 1);
    assert.equal(kpiVal(data.commercial.kpis, 'open_quotations'), 1);
    assert.equal(kpiVal(data.commercial.kpis, 'open_quote_pipeline_inr'), 50000);
    assert.equal(kpiVal(data.commercial.kpis, 'quote_to_so_conversion_pct'), 50);
    assert.equal(kpiVal(data.commercial.kpis, 'confirmed_sales_orders'), 1);
    assert.equal(kpiVal(data.commercial.kpis, 'confirmed_sales_value_inr'), 100000);
    assert.equal(data.commercial.customerDistribution.length, 1);
    assert.equal(data.commercial.customerDistribution[0].label, 'Apex Automotive');

    // Engineering & Costing accuracy
    assert.equal(kpiVal(data.engineering.kpis, 'dfm_pending_review'), 1);
    assert.equal(kpiVal(data.engineering.kpis, 'dfm_approval_rate_pct'), 50);
    assert.equal(kpiVal(data.engineering.kpis, 'costing_approved_count'), 1);
    assert.equal(data.engineering.workload.length >= 1, true);

    // Machines & Maintenance accuracy
    assert.equal(kpiVal(data.machinesAndMaintenance.kpis, 'active_fleet_machines'), 1);
    assert.equal(kpiVal(data.machinesAndMaintenance.kpis, 'machines_not_in_breakdown_pct'), 0);
    assert.equal(kpiVal(data.machinesAndMaintenance.kpis, 'open_maintenance_orders'), 1);
    assert.equal(kpiVal(data.machinesAndMaintenance.kpis, 'overdue_pm_plans'), 1);
    assert.equal(kpiVal(data.machinesAndMaintenance.kpis, 'maint_downtime_minutes'), 45);

    // Procurement & Supplier Review alert
    assert.equal(kpiVal(data.procurement.kpis, 'active_vendors'), 1);
    assert.equal(kpiVal(data.procurement.kpis, 'supplier_links_needs_review'), 1);

    // Quality & Production modules are now active & unimplemented source modules cleanly reported (never fabricated)
    assert(data.quality);
    assert.equal(data.quality.authorized, true);
    assert.equal(data.quality.drillDownRoute, '/quality');
    assert.equal(kpiVal(data.quality.kpis, 'quality_pending_inspections'), 0);

    assert(data.production);
    assert.equal(data.production.authorized, true);
    assert.equal(data.production.drillDownRoute, '/production');
    assert.equal(kpiVal(data.production.kpis, 'active_work_orders'), 0);

    assert(data.inventory);
    assert.equal(data.inventory.authorized, true);
    assert.equal(data.inventory.drillDownRoute, '/inventory');

    const pendingKeys = (data.unavailableModules as Array<{ moduleKey: string }>).map(
      (m) => m.moduleKey,
    );
    assert.deepEqual(pendingKeys.sort(), ['finance']);

    const alertIds = (data.alerts as Array<{ id: string }>).map((a) => a.id);
    assert(alertIds.includes('machine-holds'));
    assert(alertIds.includes('overdue-pm'));
    assert(alertIds.includes('dfm-pending'));
    assert(alertIds.includes('supplier-review'));
  });

  it('tailors dashboard content strictly per RBAC role without leaking unauthorized domains', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;

    await seedRoleUser(db, 'sales-dir-m1@rollamo.in', 'SALES_DIRECTOR');
    await seedRoleUser(db, 'op-m1@rollamo.in', 'OPERATOR');
    await seedRoleUser(db, 'emp-m1@rollamo.in', 'EMPLOYEE');

    const salesSession = await loginSession(baseUrl, 'sales-dir-m1@rollamo.in', TEST_PASSWORD);
    const opSession = await loginSession(baseUrl, 'op-m1@rollamo.in', TEST_PASSWORD);
    const empSession = await loginSession(baseUrl, 'emp-m1@rollamo.in', TEST_PASSWORD);

    // Sales Director: gets Commercial + Costing, NO Machines/Procurement/Unavailable Finance/Diagnostics
    const salesRes = await apiGetJson(baseUrl, salesSession, '/api/v1/dashboard/cockpit');
    assert.equal(salesRes.status, 200);
    assert.equal(salesRes.json.data.isSuperAdmin, false);
    assert.equal(salesRes.json.data.diagnosticsAuthorized, false);
    assert(salesRes.json.data.commercial);
    assert(salesRes.json.data.engineering);
    assert.equal(salesRes.json.data.machinesAndMaintenance, null);
    assert.equal(salesRes.json.data.procurement, null);
    assert.deepEqual(salesRes.json.data.unavailableModules, []);

    // Operator: gets Machines + People (SELF_SERVICE) + live Production/Quality, NO Commercial/Finance/Diagnostics
    const opRes = await apiGetJson(baseUrl, opSession, '/api/v1/dashboard/cockpit');
    assert.equal(opRes.status, 200);
    assert.equal(opRes.json.data.diagnosticsAuthorized, false);
    assert.equal(opRes.json.data.commercial, null);
    assert(opRes.json.data.machinesAndMaintenance);
    assert(opRes.json.data.production);
    assert.equal(opRes.json.data.people.scope, 'SELF_SERVICE');
    const opPending = (opRes.json.data.unavailableModules as Array<{ moduleKey: string }>).map(
      (m) => m.moduleKey,
    );
    assert.equal(opPending.includes('finance'), false);
    assert.equal(opPending.includes('production'), false);

    // Employee baseline: sees zero domain blocks, zero alerts, zero diagnostics
    const empRes = await apiGetJson(baseUrl, empSession, '/api/v1/dashboard/cockpit');
    assert.equal(empRes.status, 200);
    assert.equal(empRes.json.data.commercial, null);
    assert.equal(empRes.json.data.engineering, null);
    assert.equal(empRes.json.data.machinesAndMaintenance, null);
    assert.equal(empRes.json.data.people, null);
    assert.equal(empRes.json.data.procurement, null);
    assert.deepEqual(empRes.json.data.unavailableModules, []);
    assert.deepEqual(empRes.json.data.alerts, []);
  });

  it('degrades gracefully without 500 when later-migration tables are absent from pg_tables', async () => {
    assert(ctx);
    const { db } = ctx;
    const { createDashboardRepository, createDashboardService } = await import(
      '../modules/dashboard/index.js'
    );
    const [saUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'sa-m1@rollamo.in'))
      .limit(1);

    const partialRepo = createDashboardRepository(() => db as any);
    const service = createDashboardService({
      ...partialRepo,
      // Simulate DB before migrations 0015-0020 (missing machines, shifts, skills tables)
      async getExistingPublicTables() {
        return new Set([
          'organizations',
          'users',
          'roles',
          'permissions',
          'user_roles',
          'role_permissions',
          'customers',
          'enquiries',
          'rfqs',
          'quotation_headers',
          'sales_order_headers',
          'dfm_reviews',
          'dfm_observations',
          'engineering_drawing_revisions',
          'costing_sheets',
          'costing_engineering_invalidations',
          'employee_profiles',
          'vendors',
          'raw_materials',
          'raw_material_suppliers',
        ]);
      },
    });

    const res = await service.getCockpit({
      id: saUser.id,
      email: saUser.email,
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
      permissions: ['dashboard.overview.read'],
    });
    assert(res.commercial);
    assert.equal(res.machinesAndMaintenance, null);
    assert(res.people);
    assert.equal(
      res.people.kpis.some((k) => k.key === 'active_employees'),
      true,
    );
    assert.equal(
      res.people.kpis.some((k) => k.key === 'active_shift_assignments'),
      false,
    );
  });
});
