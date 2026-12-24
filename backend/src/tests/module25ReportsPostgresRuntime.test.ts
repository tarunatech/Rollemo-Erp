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
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { ACTIVE_REPORT_KEYS } from '../modules/reports/reports.types.js';
import { readXlsxWorkbook } from '../modules/item-master/import/xlsxWorkbookReader.js';

const { Pool } = pg;

interface IsolatedPgContext {
  baseTempDir: string;
  pgDir: string;
  uploadDir: string;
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
const TEST_PASSWORD = 'Rollamo#Module25!2026';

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
    Authorization: `Bearer ${session.accessToken}`,
    Origin: TEST_ORIGIN,
    Cookie: `rollamo_rt=${encodeURIComponent(session.refreshCookie)}; rollamo_csrf=${encodeURIComponent(session.csrfCookie)}`,
  };
}

async function extractPdfText(pdfBuffer: Buffer): Promise<string> {
  const loadingTask = getDocument({ data: new Uint8Array(pdfBuffer), verbosity: 0 });
  const pdfDoc = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const tc = await page.getTextContent();
      pages.push(
        tc.items
          .map((it) => ('str' in it ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
      );
    }
    return pages.join('\n');
  } finally {
    await loadingTask.destroy();
  }
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m25-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const uploadDir = path.join(baseTempDir, 'uploads');
  fsSync.mkdirSync(uploadDir, { recursive: true });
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

    const roleId =
      inserted?.id ??
      (await db.select().from(schema.roles).where(eq(schema.roles.code, r.code)).limit(1))[0]!.id;

    const keys = r.permissionKeys === '*' ? permRows.map((p) => p.key) : [...r.permissionKeys];
    if (keys.length > 0) {
      await db
        .insert(schema.rolePermissions)
        .values(
          keys
            .filter((k) => permIdByKey.has(k))
            .map((k) => ({ roleId, permissionId: permIdByKey.get(k)! })),
        )
        .onConflictDoNothing();
    }
  }

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.UPLOAD_DIR = uploadDir;
  process.env.STORAGE_TYPE = 'local';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/connection.js');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  ctx = {
    baseTempDir,
    pgDir,
    uploadDir,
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
  await ctx.closeAppPool();
  await ctx.pool.end();
  execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  fsSync.rmSync(ctx.baseTempDir, { recursive: true, force: true });
});

async function createUserWithRole(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
) {
  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email: email.toLowerCase(), passwordHash, status: 'ACTIVE' })
    .returning();
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, roleCode)).limit(1);
  assert.ok(role, `Role ${roleCode} must exist`);
  await db
    .insert(schema.userRoles)
    .values({ userId: user!.id, roleId: role.id, assignedBy: user!.id });
  return user!.id;
}

describe('Module 25 — Reports & Business Intelligence PG Runtime Integration', () => {
  const latencyMetrics: Array<{ name: string; ms: number }> = [];

  it('verifies RBAC role catalog & least-privilege reporting boundaries', () => {
    const prodMgr = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER')!;
    const qHead = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD')!;
    const salesDir = INITIAL_ROLES.find((r) => r.code === 'SALES_DIRECTOR')!;
    const finMgr = INITIAL_ROLES.find((r) => r.code === 'FINANCE_MANAGER')!;
    const purchMgr = INITIAL_ROLES.find((r) => r.code === 'PURCHASE_MANAGER')!;
    const operator = INITIAL_ROLES.find((r) => r.code === 'OPERATOR')!;

    assert.ok((salesDir.permissionKeys as readonly string[]).includes('reports.sales.read'));
    assert.ok((salesDir.permissionKeys as readonly string[]).includes('reports.analytics.export'));
    assert.ok(!(salesDir.permissionKeys as readonly string[]).includes('reports.finance.read'));

    assert.ok((finMgr.permissionKeys as readonly string[]).includes('reports.costing.read'));
    assert.ok((finMgr.permissionKeys as readonly string[]).includes('reports.finance.read'));

    assert.ok((prodMgr.permissionKeys as readonly string[]).includes('reports.machines.read'));
    assert.ok(!(prodMgr.permissionKeys as readonly string[]).includes('reports.sales.read'));
    assert.ok(!(prodMgr.permissionKeys as readonly string[]).includes('reports.analytics.export'));
    assert.ok(!(prodMgr.permissionKeys as readonly string[]).includes('employees.profiles.read'));

    assert.ok((qHead.permissionKeys as readonly string[]).includes('reports.quality.read'));
    assert.ok(!(qHead.permissionKeys as readonly string[]).includes('reports.costing.read'));
    assert.ok((purchMgr.permissionKeys as readonly string[]).includes('reports.procurement.read'));
    assert.equal(operator.permissionKeys.includes('reports.analytics.read'), false);
  });

  it('seeds multi-module ERP data and verifies accuracy, org isolation, RBAC, unavailability, security, and CSV/XLSX/PDF exports', async () => {
    assert.ok(ctx);
    const { db, baseUrl } = ctx;

    // Seed Org A (active) + Org B (sister company created later so Org A is first active org)
    const [orgA] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Die & Tool Pvt. Ltd.',
        legalName: 'Rollamo Die & Tool Pvt. Ltd.',
        code: 'ROLLAMO-MAIN',
        gstin: '24AABCR1234E1Z5',
        country: 'India',
        state: 'Gujarat',
        city: 'Vadodara',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    const [orgB] = await db
      .insert(schema.organizations)
      .values({
        name: 'Isolated External Org',
        legalName: 'Isolated External Org Pvt. Ltd.',
        code: 'OTHER-ORG',
        gstin: '27AABCR0000E1Z1',
        country: 'India',
        state: 'Maharashtra',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    // Users across roles
    const superId = await createUserWithRole(db, 'super.m25@rollamo.in', 'SUPER_ADMIN');
    const salesDirId = await createUserWithRole(db, 'salesdir.m25@rollamo.in', 'SALES_DIRECTOR');
    await createUserWithRole(db, 'prodmgr.m25@rollamo.in', 'PRODUCTION_MANAGER');
    await createUserWithRole(db, 'purchmgr.m25@rollamo.in', 'PURCHASE_MANAGER');
    await createUserWithRole(db, 'operator.m25@rollamo.in', 'OPERATOR');

    const superSess = await loginSession(baseUrl, 'super.m25@rollamo.in', TEST_PASSWORD);
    const salesSess = await loginSession(baseUrl, 'salesdir.m25@rollamo.in', TEST_PASSWORD);
    const prodSess = await loginSession(baseUrl, 'prodmgr.m25@rollamo.in', TEST_PASSWORD);
    const purchSess = await loginSession(baseUrl, 'purchmgr.m25@rollamo.in', TEST_PASSWORD);
    const opSess = await loginSession(baseUrl, 'operator.m25@rollamo.in', TEST_PASSWORD);

    // 1. Seed Commercial + Engineering + Costing + Quotation + Sales Orders
    const [cust1] = await db
      .insert(schema.customers)
      .values({
        customerCode: 'CUST-M25-01',
        name: '=SUM(A1) Apex Automotive', // Deliberate formula-injection test name
        legalName: 'Apex Automotive India Pvt Ltd',
        gstin: '24AABCA1234E1Z2',
        billingCountry: 'India',
        billingState: 'Gujarat',
        currency: 'INR',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [enq1] = await db
      .insert(schema.enquiries)
      .values({
        enquiryNumber: 'ENQ-2026-0001',
        customerId: cust1!.id,
        subject: 'Precision Stamping Bracket',
        source: 'EMAIL',
        priority: 'HIGH',
        status: 'WON',
        receivedAt: new Date('2026-06-05T10:00:00+05:30'),
        closedAt: new Date('2026-06-06T09:00:00+05:30'),
        closedByUserId: superId,
        assignedToUserId: superId,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [enq2] = await db
      .insert(schema.enquiries)
      .values({
        enquiryNumber: 'ENQ-2026-0002',
        customerId: cust1!.id,
        subject: 'Pending Fixture Study',
        source: 'WEBSITE',
        priority: 'MEDIUM',
        status: 'NEW',
        receivedAt: new Date('2026-06-10T10:00:00+05:30'),
        assignedToUserId: superId,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [rfq1] = await db
      .insert(schema.rfqs)
      .values({
        rfqNumber: 'RFQ-2026-0001',
        customerId: cust1!.id,
        enquiryId: enq1!.id,
        rfqDate: new Date('2026-06-06T09:00:00+05:30'),
        submissionDeadline: new Date('2026-06-20T18:00:00+05:30'),
        currency: 'INR',
        status: 'QUOTED',
        assignedToUserId: superId,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [rfqItem1] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq1!.id,
        lineNumber: 1,
        customerPartNumber: 'APEX-BRK-01',
        partName: 'Chassis Bracket',
        description: 'CRCA 2mm Stamped Bracket',
        quantity: '100.000',
        uom: 'NOS',
        status: 'COSTED',
      })
      .returning();

    const [dfm0] = await db
      .insert(schema.dfmReviews)
      .values({
        rfqId: rfq1!.id,
        rfqItemId: rfqItem1!.id,
        reviewCycleNumber: 1,
        dfmNumber: 'DFM-2026-0000',
        status: 'SUPERSEDED',
        feasibilityOutcome: 'FEASIBLE',
        riskLevel: 'LOW',
        recommendedMaterial: 'CRCA IS 513',
        recommendedProcess: 'Progressive Press',
        noDrawingWaiverReason: 'Initial baseline review waiver',
        assignedEngineerId: superId,
        submittedBy: superId,
        submittedAt: new Date('2026-06-06T12:00:00+05:30'),
        approvedBy: superId,
        approvedAt: new Date('2026-06-06T14:00:00+05:30'),
        createdAt: new Date('2026-06-06T11:00:00+05:30'),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [dfm1] = await db
      .insert(schema.dfmReviews)
      .values({
        rfqId: rfq1!.id,
        rfqItemId: rfqItem1!.id,
        reviewCycleNumber: 2,
        dfmNumber: 'DFM-2026-0001',
        supersedesReviewId: dfm0!.id,
        status: 'APPROVED',
        feasibilityOutcome: 'FEASIBLE',
        riskLevel: 'LOW',
        recommendedMaterial: 'CRCA IS 513',
        recommendedProcess: 'Progressive Press',
        noDrawingWaiverReason: 'Standard geometry test waiver',
        assignedEngineerId: superId,
        submittedBy: superId,
        submittedAt: new Date('2026-06-07T10:00:00+05:30'),
        approvedBy: superId,
        approvedAt: new Date('2026-06-07T12:00:00+05:30'),
        createdAt: new Date('2026-06-07T09:00:00+05:30'),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [cost1] = await db
      .insert(schema.costingSheets)
      .values({
        rfqId: rfq1!.id,
        rfqItemId: rfqItem1!.id,
        dfmReviewId: dfm1!.id,
        costingNumber: 'COST-2026-0001',
        versionNumber: 1,
        status: 'APPROVED',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        baseQuantity: '100.000',
        unitOfMeasure: 'NOS',
        pricingMethod: 'MARKUP_ON_COST',
        targetMarginOrMarkupPct: '20.0000',
        contingencyPct: '0.0000',
        roundingMode: 'HALF_UP',
        roundingStep: '0.0100',
        engineeringSnapshotJson: {
          dfmReviewId: dfm1!.id,
          dfmNumber: dfm1!.dfmNumber,
          reviewCycleNumber: 2,
          feasibilityOutcome: 'FEASIBLE',
          riskLevel: 'LOW',
          recommendedMaterial: 'CRCA IS 513',
          recommendedProcess: 'Progressive Press',
          recommendedToolingType: null,
          surfaceTreatment: null,
          machineClass: null,
          cavityCount: null,
          cycleTimeEstimateSec: null,
          subcontractingRequired: false,
          conditionsSummary: null,
          technicalNotes: null,
          noDrawingWaiverReason: 'Standard geometry test waiver',
          targetRevisionId: null,
          revisionCode: null,
          revisionNumber: null,
          drawingType: null,
          documentId: null,
          capturedAt: '2026-06-08T12:00:00.000Z',
        },
        totalMfgCostPerUnit: '800.0000',
        recommendedSellingPricePerUnit: '1000.0000',
        effectiveMarginPct: '20.0000',
        totalBatchSellingValue: '100000.0000',
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
        calculationHash: 'a'.repeat(64),
        calculatedAt: new Date('2026-06-08T10:00:00+05:30'),
        calculatedBy: superId,
        submittedAt: new Date('2026-06-08T11:00:00+05:30'),
        submittedBy: superId,
        approvedBy: superId,
        approvedAt: new Date('2026-06-08T12:00:00+05:30'),
        createdAt: new Date('2026-06-08T09:00:00+05:30'),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.costingEngineeringInvalidations).values({
      costingSheetId: cost1!.id,
      rfqItemId: rfqItem1!.id,
      supersededDfmReviewId: dfm0!.id,
      reopenedDfmReviewId: dfm1!.id,
      costingStatusAtInvalidation: 'APPROVED',
      reason: 'Customer updated hole tolerance after initial quote',
      invalidatedBy: superId,
      invalidatedAt: new Date('2026-06-09T11:00:00+05:30'),
    });

    // Two quotations in Org A:
    // 1) ACCEPTED (INR 118,000) converted to CONFIRMED SO (INR 118,000)
    // 2) ISSUED open quote (INR 59,000) — must stay in Open Quote Pipeline ONLY, never in Confirmed Sales!
    const [qAccepted] = await db
      .insert(schema.quotationHeaders)
      .values({
        organizationId: orgA!.id,
        customerId: cust1!.id,
        primaryRfqId: rfq1!.id,
        quotationNumber: 'QTN-2026-0001',
        revisionNumber: 1,
        displayNumber: 'QTN-2026-0001-R1',
        status: 'DRAFT',
        customerNameSnapshot: cust1!.name,
        issuerLegalNameSnapshot: orgA!.legalName,
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        grandTotal: '118000.0000',
        calculationHash: 'b'.repeat(64),
        createdAt: new Date('2026-06-10T12:00:00+05:30'),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [qOpen] = await db
      .insert(schema.quotationHeaders)
      .values({
        organizationId: orgA!.id,
        customerId: cust1!.id,
        primaryRfqId: rfq1!.id,
        quotationNumber: 'QTN-2026-0002',
        revisionNumber: 1,
        displayNumber: 'QTN-2026-0002-R1',
        status: 'DRAFT',
        customerNameSnapshot: cust1!.name,
        issuerLegalNameSnapshot: orgA!.legalName,
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        grandTotal: '59000.0000',
        calculationHash: 'c'.repeat(64),
        createdAt: new Date('2026-06-12T12:00:00+05:30'),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [qItem1] = await db
      .insert(schema.quotationItems)
      .values({
        quotationId: qAccepted!.id,
        rfqId: rfq1!.id,
        rfqItemId: rfqItem1!.id,
        costingSheetId: cost1!.id,
        dfmReviewId: dfm1!.id,
        lineNumber: 1,
        customerPartNumber: 'APEX-BRK-01',
        partName: 'Chassis Bracket',
        uom: 'NOS',
        dfmNumber: dfm1!.dfmNumber,
        sourceCostingNumber: cost1!.costingNumber,
        sourceCostingVersion: 1,
        sourceReferenceQty: '100.000',
        sourceCalculationHash: 'a'.repeat(64),
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '2F.1.0',
        sourceApprovedBy: superId,
        sourceApprovedAt: new Date('2026-06-08T12:00:00+05:30'),
        quotedQuantity: '100.000',
        unitSellingPrice: '1050.0000',
        hsnSacCode: '87089900',
        gstRatePct: '18.0000',
        taxableAmount: '105000.0000',
        taxAmount: '18900.0000',
        lineTotal: '123900.0000',
      })
      .returning();

    const qDocs = await db
      .insert(schema.documents)
      .values([
        {
          originalFilename: 'QTN-2026-0001-R1.pdf',
          storageProvider: 'local',
          storageKey: `qt/${crypto.randomUUID()}`,
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          sha256Checksum: 'b'.repeat(64),
          uploadedBy: superId,
          isActive: true,
        },
        {
          originalFilename: 'QTN-2026-0002-R1.pdf',
          storageProvider: 'local',
          storageKey: `qt/${crypto.randomUUID()}`,
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          sha256Checksum: 'c'.repeat(64),
          uploadedBy: superId,
          isActive: true,
        },
      ])
      .returning();

    const tSubmit = new Date('2026-06-10T12:02:00+05:30');
    const tApprove = new Date('2026-06-10T12:04:00+05:30');
    const tIssue = new Date('2026-06-10T12:05:00+05:30');
    await db
      .update(schema.quotationHeaders)
      .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: tSubmit, submittedBy: superId })
      .where(eq(schema.quotationHeaders.id, qAccepted!.id));
    await db
      .update(schema.quotationHeaders)
      .set({ status: 'APPROVED', approvedAt: tApprove, approvedBy: salesDirId })
      .where(eq(schema.quotationHeaders.id, qAccepted!.id));
    await db
      .update(schema.quotationHeaders)
      .set({
        status: 'ISSUED',
        issueDate: '2026-06-10',
        validUntil: '2026-07-10',
        issuedAt: tIssue,
        issuedBy: superId,
      })
      .where(eq(schema.quotationHeaders.id, qAccepted!.id));
    await db.insert(schema.quotationDocuments).values({
      quotationId: qAccepted!.id,
      documentId: qDocs[0]!.id,
      documentKind: 'QUOTATION_PDF',
      revisionNumber: 1,
      generatedBy: superId,
      isOfficialIssuedCopy: true,
    });
    await db
      .update(schema.quotationHeaders)
      .set({
        status: 'ACCEPTED',
        acceptedAt: new Date('2026-06-11T12:00:00+05:30'),
        acceptedBy: superId,
        customerPoReference: 'PO-CUST-01',
        customerAcceptanceDate: '2026-06-11',
      })
      .where(eq(schema.quotationHeaders.id, qAccepted!.id));

    await db
      .update(schema.quotationHeaders)
      .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: tSubmit, submittedBy: superId })
      .where(eq(schema.quotationHeaders.id, qOpen!.id));
    await db
      .update(schema.quotationHeaders)
      .set({ status: 'APPROVED', approvedAt: tApprove, approvedBy: salesDirId })
      .where(eq(schema.quotationHeaders.id, qOpen!.id));
    await db
      .update(schema.quotationHeaders)
      .set({
        status: 'ISSUED',
        issueDate: '2026-06-12',
        validUntil: '2026-07-12',
        issuedAt: new Date('2026-06-12T12:05:00+05:30'),
        issuedBy: superId,
      })
      .where(eq(schema.quotationHeaders.id, qOpen!.id));
    await db.insert(schema.quotationDocuments).values({
      quotationId: qOpen!.id,
      documentId: qDocs[1]!.id,
      documentKind: 'QUOTATION_PDF',
      revisionNumber: 1,
      generatedBy: superId,
      isOfficialIssuedCopy: true,
    });

    // Confirmed SO in Org A (118,000), Draft SO in Org A (50,000 - excluded from confirmed), Org B Confirmed SO (999,999 - excluded by org isolation!)
    const [soConfirmed] = await db
      .insert(schema.salesOrderHeaders)
      .values({
        organizationId: orgA!.id,
        customerId: cust1!.id,
        quotationId: qAccepted!.id,
        primaryRfqId: rfq1!.id,
        salesOrderNumber: 'SO-2026-0001',
        displayNumber: 'SO-2026-0001-R1',
        status: 'DRAFT',
        customerPoNumber: '=HYPERLINK("http://bad","PO-1")',
        customerPoDate: '2026-06-14',
        orderDate: '2026-06-15',
        quotationNumberSnapshot: qAccepted!.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: qAccepted!.displayNumber,
        quotationCalculationHashSnapshot: qAccepted!.calculationHash!,
        customerNameSnapshot: cust1!.name,
        issuerLegalNameSnapshot: orgA!.legalName,
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        grandTotal: '118000.0000',
        calculationHash: 'd'.repeat(64),
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.salesOrderHeaders).values([
      {
        organizationId: orgA!.id,
        customerId: cust1!.id,
        quotationId: qAccepted!.id,
        salesOrderNumber: 'SO-2026-0002',
        displayNumber: 'SO-2026-0002-R1',
        status: 'DRAFT',
        orderDate: '2026-06-16',
        quotationNumberSnapshot: qAccepted!.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: qAccepted!.displayNumber,
        quotationCalculationHashSnapshot: qAccepted!.calculationHash!,
        customerNameSnapshot: cust1!.name,
        issuerLegalNameSnapshot: orgA!.legalName,
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        grandTotal: '50000.0000',
        calculationHash: 'e'.repeat(64),
        createdBy: superId,
        updatedBy: superId,
      },
      {
        organizationId: orgB!.id,
        customerId: cust1!.id,
        quotationId: qAccepted!.id,
        salesOrderNumber: 'SO-ORG-B-999',
        displayNumber: 'SO-ORG-B-999',
        status: 'CONFIRMED',
        customerPoNumber: 'ORG-B-PO',
        customerPoDate: '2026-06-14',
        orderDate: '2026-06-15',
        submittedAt: new Date('2026-06-15T09:00:00+05:30'),
        approvedAt: new Date('2026-06-15T09:30:00+05:30'),
        confirmedAt: new Date('2026-06-15T10:00:00+05:30'),
        quotationNumberSnapshot: qAccepted!.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: qAccepted!.displayNumber,
        quotationCalculationHashSnapshot: qAccepted!.calculationHash!,
        customerNameSnapshot: 'Org B Leak Check',
        issuerLegalNameSnapshot: orgB!.legalName,
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        taxRegime: 'GST',
        grandTotal: '999999.0000',
        calculationHash: 'f'.repeat(64),
        createdBy: superId,
        updatedBy: superId,
      },
    ]);

    await db.insert(schema.salesOrderItems).values({
      salesOrderId: soConfirmed!.id,
      quotationId: qAccepted!.id,
      quotationItemId: qItem1!.id,
      rfqId: rfq1!.id,
      rfqItemId: rfqItem1!.id,
      costingSheetId: cost1!.id,
      dfmReviewId: dfm1!.id,
      lineNumber: 1,
      customerPartNumber: 'APEX-BRK-01',
      partName: 'Chassis Bracket',
      uom: 'NOS',
      dfmNumber: dfm1!.dfmNumber,
      sourceCostingNumber: cost1!.costingNumber,
      sourceCostingVersion: 1,
      sourceQuotationQty: '100.000',
      orderedQuantity: '100.000',
      unitSellingPrice: '1000.0000',
      hsnSacCode: '87089900',
      gstRatePct: '18.0000',
      taxableAmount: '100000.0000',
      taxAmount: '18000.0000',
      lineTotal: '118000.0000',
    });

    await db
      .update(schema.salesOrderHeaders)
      .set({
        status: 'PENDING_APPROVAL',
        submittedBy: superId,
        submittedAt: new Date('2026-06-15T09:00:00+05:30'),
      })
      .where(eq(schema.salesOrderHeaders.id, soConfirmed!.id));
    await db
      .update(schema.salesOrderHeaders)
      .set({
        approvedBy: salesDirId,
        approvedAt: new Date('2026-06-15T09:30:00+05:30'),
      })
      .where(eq(schema.salesOrderHeaders.id, soConfirmed!.id));
    await db
      .update(schema.salesOrderHeaders)
      .set({
        status: 'CONFIRMED',
        confirmedBy: superId,
        confirmedAt: new Date('2026-06-15T10:00:00+05:30'),
      })
      .where(eq(schema.salesOrderHeaders.id, soConfirmed!.id));

    // 2. Seed Machines + Maintenance + Overdue PM
    const [mCat] = await db.select().from(schema.machineCategories).limit(1);
    assert.ok(mCat, 'Seeded machine category required');
    const [machine1] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'MCH-VMC-01',
        machineName: 'Fanuc Robodrill VMC',
        categoryId: mCat.id,
        status: 'BREAKDOWN',
        locationDescription: 'Shop Floor Bay 1',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.machineMaintenancePlans).values({
      machineId: machine1!.id,
      planCode: 'PM-SPINDLE-M',
      planName: 'Spindle Lubrication Check',
      maintenanceCategory: 'LUBRICATION',
      recurrenceUnit: 'MONTHLY',
      intervalValue: 1,
      anchorDate: '2026-01-01',
      nextNominalDate: '2026-01-01',
      nextDueDate: '2026-01-01', // Overdue relative to current date
      isActive: true,
      createdBy: superId,
      updatedBy: superId,
    });

    await db.insert(schema.machineMaintenanceOrders).values({
      ticketNumber: 'MNT-2026-0001',
      machineId: machine1!.id,
      maintenanceType: 'CORRECTIVE',
      severity: 'HIGH',
      status: 'IN_PROGRESS',
      title: 'ATC Tool Changer Jam',
      blockingHoldActive: true,
      downtimeMinutes: 95,
      reportedByUserId: superId,
      reportedAt: new Date('2026-06-15T14:00:00+05:30'),
    });

    // 3. Seed Vendors + Item Master + BOM
    await db
      .insert(schema.vendorCategories)
      .values({ code: 'RAW_STEEL', name: 'Alloy Steel Suppliers', isSystem: true, isActive: true })
      .onConflictDoNothing();
    const [vCat] = await db
      .select()
      .from(schema.vendorCategories)
      .where(eq(schema.vendorCategories.code, 'RAW_STEEL'))
      .limit(1);

    const [vendor1] = await db
      .insert(schema.vendors)
      .values({
        vendorCode: 'VND-001',
        legalName: 'Kalyani Special Steels Ltd',
        displayName: 'Kalyani Special Steels',
        categoryId: vCat!.id,
        vendorType: 'MANUFACTURER',
        status: 'ACTIVE',
        msmeCategory: 'SMALL',
        creditPeriodDays: 45,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [rm1] = await db
      .insert(schema.rawMaterials)
      .values({ materialGrade: 'D2 Tool Steel', isActive: true, createdBy: superId, updatedBy: superId })
      .returning();

    const [rmSize1] = await db
      .insert(schema.rawMaterialSizes)
      .values({
        rawMaterialId: rm1!.id,
        sizeLabel: '50 x 12 mm Flat',
        normalizedSize: '50x12mm',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.rawMaterialSuppliers).values([
      {
        rawMaterialId: rm1!.id,
        rawMaterialSizeId: rmSize1!.id,
        vendorId: vendor1!.id,
        matchStatus: 'VERIFIED',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      },
      {
        rawMaterialId: rm1!.id,
        rawMaterialSizeId: rmSize1!.id,
        rawSupplierText: 'Unmapped Legacy Trader',
        matchStatus: 'NEEDS_REVIEW',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      },
    ]);

    const [part1] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'APEX-BRK-01',
        partDescription: 'Chassis Bracket',
        itemType: 'MANUFACTURED',
        rawMaterialId: rm1!.id,
        rawMaterialSizeId: rmSize1!.id,
        weightPerPieceKg: '0.2500',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.bomHeaders).values({
      bomNumber: 'BOM-0001',
      parentPartId: part1!.id,
      isActive: true,
      createdBy: superId,
      updatedBy: superId,
    });

    // 4. Seed People, Shifts & Skill Matrix
    const [emp1] = await db
      .insert(schema.employeeProfiles)
      .values({
        employeeCode: 'EMP-M25-01',
        firstName: 'Vikram',
        lastName: 'Desai',
        department: 'Production',
        designation: 'CNC Setter',
        employmentStatus: 'ACTIVE',
        isActive: true,
      })
      .returning();

    const [shift1] = await db
      .insert(schema.shiftDefinitions)
      .values({
        shiftCode: 'MORN',
        shiftName: 'Morning Production Shift',
        category: 'MORNING',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [shiftRev1] = await db
      .insert(schema.shiftDefinitionRevisions)
      .values({
        shiftDefinitionId: shift1!.id,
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
        createdBy: superId,
      })
      .returning();

    await db
      .update(schema.shiftDefinitions)
      .set({ currentRevisionId: shiftRev1!.id })
      .where(eq(schema.shiftDefinitions.id, shift1!.id));

    const [cal1] = await db
      .insert(schema.shiftCalendars)
      .values({
        calendarCode: 'PLANT-MAIN',
        calendarName: 'Main Plant Calendar',
        isDefault: true,
        timezone: 'Asia/Kolkata',
        effectiveFrom: '2026-01-01',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    await db.insert(schema.shiftCalendarShiftSchedules).values({
      calendarId: cal1!.id,
      shiftDefinitionId: shift1!.id,
      effectiveFrom: '2026-01-01',
      reason: 'Default Morning shift operating schedule',
      isActive: true,
      createdBy: superId,
      updatedBy: superId,
    });

    await db.insert(schema.employeeShiftAssignments).values({
      employeeId: emp1!.id,
      shiftDefinitionId: shift1!.id,
      calendarId: cal1!.id,
      effectiveFrom: '2026-06-01',
      status: 'ACTIVE',
      assignmentReason: 'Assigned to Morning VMC cell',
      createdBy: superId,
      updatedBy: superId,
    });

    const [skCat] = await db
      .insert(schema.skillCategories)
      .values({
        categoryCode: 'MACHINING',
        categoryName: 'Machining Operations',
        displayOrder: 1,
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [skScale] = await db
      .insert(schema.skillProficiencyScales)
      .values({
        scaleCode: 'STD-4',
        scaleName: '4-Level Shop Competency',
        isDefault: true,
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [skLevel] = await db
      .insert(schema.skillProficiencyLevels)
      .values({
        scaleId: skScale!.id,
        levelRank: 3,
        levelCode: 'L3',
        levelName: 'Independent Operator',
        isActive: true,
      })
      .returning();

    const [skDef] = await db
      .insert(schema.skillDefinitions)
      .values({
        categoryId: skCat!.id,
        proficiencyScaleId: skScale!.id,
        skillCode: 'VMC-SETUP',
        skillName: 'VMC 3-Axis Setup',
        isActive: true,
        createdBy: superId,
        updatedBy: superId,
      })
      .returning();

    const [empSkill] = await db
      .insert(schema.employeeSkills)
      .values({
        employeeId: emp1!.id,
        skillId: skDef!.id,
        proficiencyLevelId: skLevel!.id,
        assessmentDate: '2026-06-01',
        status: 'DRAFT',
        createdBy: salesDirId,
        updatedBy: salesDirId,
      })
      .returning();

    await db
      .update(schema.employeeSkills)
      .set({
        status: 'PENDING_VERIFICATION',
        submittedBy: salesDirId,
        submittedAt: new Date('2026-06-01T12:00:00+05:30'),
      })
      .where(eq(schema.employeeSkills.id, empSkill!.id));

    await db
      .update(schema.employeeSkills)
      .set({
        status: 'VERIFIED',
        verifiedBy: superId,
        verifiedAt: new Date('2026-06-02T10:00:00+05:30'),
        verificationReason: 'Verified practical setup test',
      })
      .where(eq(schema.employeeSkills.id, empSkill!.id));

    // ── Check 1: Unauthorized Operator blocked completely ──────────────────────
    const opCatalog = await fetch(`${baseUrl}/api/v1/reports/catalog`, {
      headers: authHeaders(opSess),
    });
    assert.equal(opCatalog.status, 403);

    // ── Check 2: Validation & Anti-tamper Tests ──────────────────────────────
    const orgIdReject = await fetch(
      `${baseUrl}/api/v1/reports/executive?organizationId=${orgB!.id}`,
      { headers: authHeaders(superSess) },
    );
    assert.equal(orgIdReject.status, 400);

    const badDateRange = await fetch(
      `${baseUrl}/api/v1/reports/executive?dateFrom=2026-06-20&dateTo=2026-06-01`,
      { headers: authHeaders(superSess) },
    );
    assert.equal(badDateRange.status, 400);

    const oversizeRange = await fetch(
      `${baseUrl}/api/v1/reports/executive?dateFrom=2020-01-01&dateTo=2026-12-31`,
      { headers: authHeaders(superSess) },
    );
    assert.equal(oversizeRange.status, 400);

    // ── Check 3: Executive Overview Accuracy & Org Isolation ─────────────────
    const t0 = Date.now();
    const execRes = await fetch(
      `${baseUrl}/api/v1/reports/executive?dateFrom=2026-06-01&dateTo=2026-06-30&comparePreviousPeriod=true`,
      { headers: authHeaders(superSess) },
    );
    assert.equal(execRes.status, 200);
    latencyMetrics.push({ name: 'GET /reports/executive', ms: Date.now() - t0 });

    const execBody = (await execRes.json()) as {
      data: {
        headlineKpis: Array<{ key: string; value: number; comparisonValue: number | null; formula: string }>;
        modules: Array<{ moduleKey: string; availabilityStatus: string; kpis: Array<{ key: string; value: number }> }>;
        commercialMonthlyTrend: Array<{ period: string; amountInr: number }>;
      };
    };

    const kpiMap = new Map(execBody.data.headlineKpis.map((k) => [k.key, k]));
    // Only the 118,000 CONFIRMED SO in Org A must count (not Draft SO 50,000, not Quote 59,000, not Org B 999,999!)
    assert.equal(kpiMap.get('confirmed_sales_inr')!.value, 118000);
    assert.equal(kpiMap.get('confirmed_order_count')!.value, 1);
    assert.equal(kpiMap.get('active_quotation_pipeline_inr')!.value, 59000);
    assert.equal(kpiMap.get('quote_to_so_conversion_pct')!.value, 50); // 1 of 2 quotes converted
    // 1 of 2 DFM reviews approved (dfm0 SUPERSEDED, dfm1 APPROVED) -> 50%
    assert.equal(kpiMap.get('dfm_approval_rate_pct')!.value, 50);
    assert.equal(kpiMap.get('active_maintenance_holds')!.value, 1);
    assert.equal(kpiMap.get('confirmed_sales_inr')!.comparisonValue, 0);
    assert.ok(kpiMap.get('confirmed_sales_inr')!.formula.includes('sales_order_headers'));

    const prodCard = execBody.data.modules.find((m) => m.moduleKey === 'production');
    assert.ok(prodCard);
    assert.equal(prodCard.availabilityStatus, 'ACTIVE');
    assert.ok(prodCard.kpis.length >= 2);

    // ── Check 4: Role Boundary & HR PII Isolation ────────────────────────────
    // PRODUCTION_MANAGER has people_shift_coverage & people_skill_matrix, NOT people_employee_directory, NOT sales/export
    const prodPeopleShift = await fetch(`${baseUrl}/api/v1/reports/views/people_shift_coverage`, {
      headers: authHeaders(prodSess),
    });
    assert.equal(prodPeopleShift.status, 200);

    const prodPeopleHrDenied = await fetch(
      `${baseUrl}/api/v1/reports/views/people_employee_directory`,
      { headers: authHeaders(prodSess) },
    );
    assert.equal(prodPeopleHrDenied.status, 403);

    const superPeopleHrAllowed = await fetch(
      `${baseUrl}/api/v1/reports/views/people_employee_directory`,
      { headers: authHeaders(superSess) },
    );
    assert.equal(superPeopleHrAllowed.status, 200);

    const prodSalesDenied = await fetch(`${baseUrl}/api/v1/reports/categories/sales`, {
      headers: authHeaders(prodSess),
    });
    assert.equal(prodSalesDenied.status, 403);

    const prodExportDenied = await fetch(
      `${baseUrl}/api/v1/reports/views/machine_master_register/export?format=csv`,
      { headers: authHeaders(prodSess) },
    );
    assert.equal(prodExportDenied.status, 403);

    // Active Production category returns KPIs and reports for PRODUCTION_MANAGER, 403 for SALES_DIRECTOR
    const prodCategoryActive = await fetch(`${baseUrl}/api/v1/reports/categories/production`, {
      headers: authHeaders(prodSess),
    });
    assert.equal(prodCategoryActive.status, 200);
    const activeJson = (await prodCategoryActive.json()) as {
      data: { category: { availabilityStatus: string }; kpis: Array<{ key: string; value: number }>; availableReports: Array<{ reportKey: string }> };
    };
    assert.equal(activeJson.data.category.availabilityStatus, 'ACTIVE');
    assert.ok(activeJson.data.kpis.length >= 4);
    assert.ok(
      activeJson.data.availableReports.some((r) => r.reportKey === 'production_work_order_register'),
    );

    const salesProdDenied = await fetch(`${baseUrl}/api/v1/reports/categories/production`, {
      headers: authHeaders(salesSess),
    });
    assert.equal(salesProdDenied.status, 403);

    // ── Check 5: Procurement, Machines, Costing & Pagination Accuracy ─────────
    const purchSummary = await fetch(`${baseUrl}/api/v1/reports/categories/procurement`, {
      headers: authHeaders(purchSess),
    });
    assert.equal(purchSummary.status, 200);
    const purchBody = (await purchSummary.json()) as {
      data: { kpis: Array<{ key: string; value: number }> };
    };
    assert.equal(purchBody.data.kpis.find((k) => k.key === 'active_vendors')?.value, 1);
    assert.equal(purchBody.data.kpis.find((k) => k.key === 'needs_review_suppliers'), undefined);

    const superPurchSummary = await fetch(`${baseUrl}/api/v1/reports/categories/procurement`, {
      headers: authHeaders(superSess),
    });
    assert.equal(superPurchSummary.status, 200);
    const superPurchBody = (await superPurchSummary.json()) as {
      data: { kpis: Array<{ key: string; value: number }> };
    };
    assert.equal(superPurchBody.data.kpis.find((k) => k.key === 'active_vendors')?.value, 1);
    assert.equal(superPurchBody.data.kpis.find((k) => k.key === 'needs_review_suppliers')?.value, 1);

    // Verify all 21 active report views execute cleanly against PostgreSQL for SUPER_ADMIN
    for (const rk of ACTIVE_REPORT_KEYS) {
      const tRep = Date.now();
      const viewRes = await fetch(`${baseUrl}/api/v1/reports/views/${rk}`, {
        headers: authHeaders(superSess),
      });
      assert.equal(viewRes.status, 200, `Expected 200 for report view ${rk}`);
      latencyMetrics.push({ name: `GET /reports/views/${rk}`, ms: Date.now() - tRep });
    }

    const emptyDateRes = await fetch(
      `${baseUrl}/api/v1/reports/views/sales_order_register?dateFrom=2024-01-01&dateTo=2024-01-31`,
      { headers: authHeaders(salesSess) },
    );
    assert.equal(emptyDateRes.status, 200);
    const emptyBody = (await emptyDateRes.json()) as {
      data: { rows: unknown[]; meta: { total: number }; kpis: Array<{ key: string; value: number }> };
    };
    assert.equal(emptyBody.data.rows.length, 0);
    assert.equal(emptyBody.data.meta.total, 0);
    assert.equal(emptyBody.data.kpis.find((k) => k.key === 'confirmed_sales_inr')?.value, 0);

    // Verify all 21 active report endpoints succeed for SUPER_ADMIN and measure latency
    const tDetail = Date.now();
    const pmRes = await fetch(`${baseUrl}/api/v1/reports/views/machine_pm_compliance`, {
      headers: authHeaders(prodSess),
    });
    assert.equal(pmRes.status, 200);
    latencyMetrics.push({ name: 'GET /reports/views/machine_pm_compliance', ms: Date.now() - tDetail });
    const pmJson = (await pmRes.json()) as {
      data: { rows: Array<{ dueState: string }> };
    };
    assert.equal(pmJson.data.rows[0]?.dueState, 'OVERDUE');

    // ── Check 6: CSV Formula Neutralization + XLSX + PDF Binary Exports & Audit Log ─
    const csvExport = await fetch(
      `${baseUrl}/api/v1/reports/views/sales_order_register/export?format=csv`,
      { headers: authHeaders(salesSess) },
    );
    assert.equal(csvExport.status, 200);
    assert.equal(csvExport.headers.get('x-content-type-options'), 'nosniff');
    assert.match(csvExport.headers.get('content-disposition') ?? '', /^attachment;/);
    const csvBytes = Buffer.from(await csvExport.arrayBuffer());
    assert.deepEqual([...csvBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CSV wire payload must start with UTF-8 BOM');
    const csvText = csvBytes.subarray(3).toString('utf8');
    assert.ok(csvText.includes("'=SUM(A1) Apex Automotive"), 'Formula injection customer name must be neutralized');
    assert.ok(csvText.includes("'=HYPERLINK("), 'Formula injection customer PO must be neutralized');
    assert.ok(!csvText.includes('SO-ORG-B-999'), 'Org B sales order must never appear in export');

    const xlsxExport = await fetch(
      `${baseUrl}/api/v1/reports/views/sales_order_register/export?format=xlsx`,
      { headers: authHeaders(salesSess) },
    );
    assert.equal(xlsxExport.status, 200);
    const xlsxBuf = Buffer.from(await xlsxExport.arrayBuffer());
    const parsedWorkbook = readXlsxWorkbook(xlsxBuf);
    const dataSheet = parsedWorkbook.sheets.get('Report');
    assert.ok(dataSheet, 'Expected "Report" worksheet in exported XLSX');
    const dataRows = Array.from(dataSheet.rows.values()).map((cellMap) =>
      Array.from(cellMap.values())
        .map((c) => c.displayValue)
        .join(' '),
    );
    assert.ok(dataRows.some((line) => line.includes('Rollamo Die & Tool')));
    assert.ok(dataRows.some((line) => line.includes('SO-2026-0001-R1')));
    assert.ok(dataRows.some((line) => line.includes("'=SUM(A1) Apex Automotive")));

    const pdfExport = await fetch(
      `${baseUrl}/api/v1/reports/views/sales_order_register/export?format=pdf`,
      { headers: authHeaders(salesSess) },
    );
    assert.equal(pdfExport.status, 200);
    const pdfBuf = Buffer.from(await pdfExport.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
    const extractedPdf = await extractPdfText(pdfBuf);
    assert.ok(extractedPdf.includes('SO-2026-0001-R1'));
    assert.ok(extractedPdf.includes('Rollamo Die & Tool'));

    // Verify 3 REPORT_EXPORTED audit log entries were recorded
    const exportAuditLogs = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'REPORT_EXPORTED'));
    assert.equal(exportAuditLogs.length, 3);

    // ── Check 7: Module 18 Quality Reports Active & PII-Free ────────────────
    const qualityCategoryRes = await fetch(`${baseUrl}/api/v1/reports/categories/quality`, {
      headers: authHeaders(superSess),
    });
    assert.equal(qualityCategoryRes.status, 200);
    const qualityCategoryJson = (await qualityCategoryRes.json()) as {
      data: { category: { availabilityStatus: string }; kpis: Array<{ key: string }> };
    };
    assert.equal(qualityCategoryJson.data.category.availabilityStatus, 'ACTIVE');
    assert.ok(qualityCategoryJson.data.kpis.some((k) => k.key === 'pending_inspections_count'));
    assert.ok(qualityCategoryJson.data.kpis.some((k) => k.key === 'total_accepted_qty'));
    assert.ok(qualityCategoryJson.data.kpis.some((k) => k.key === 'total_rework_qty'));

    // Sales Director has no quality report permissions -> 403
    const salesQualityDenied = await fetch(`${baseUrl}/api/v1/reports/views/quality_inspection_register`, {
      headers: authHeaders(salesSess),
    });
    assert.equal(salesQualityDenied.status, 403);

    assert.ok(latencyMetrics.length >= 2);
  });
});
