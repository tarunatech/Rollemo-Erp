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
import { calculateQuotation } from '../modules/quotations/quotation.calculator.js';

const { Pool } = pg;

interface IsolatedServerContext {
  pgDir: string;
  storageRoot: string;
  pgPort: number;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  server: http.Server;
  closeAppPool: () => Promise<void>;
  baseUrl: string;
}

interface HttpSession {
  email: string;
  accessToken: string;
  csrfCookie: string;
  refreshCookie: string;
}

let ctx: IsolatedServerContext | null = null;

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
    const firstPart = raw.split(';')[0] ?? '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      cookies[firstPart.slice(0, eqIdx).trim()] = decodeURIComponent(firstPart.slice(eqIdx + 1).trim());
    }
  }
  return cookies;
}

async function loginSession(
  baseUrl: string,
  origin: string,
  email: string,
  password: string,
): Promise<HttpSession> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Expected login 200 for ${email}, got ${res.status}`);
  const cookies = parseSetCookies(res);
  const json = (await res.json()) as {
    success: boolean;
    data: { accessToken: string; csrfToken: string };
  };
  assert.equal(json.success, true);
  assert.ok(json.data.accessToken);
  assert.ok(cookies.rollamo_rt, 'HttpOnly refresh cookie rollamo_rt must be set');
  assert.ok(cookies.rollamo_csrf, 'CSRF cookie rollamo_csrf must be set');

  return {
    email,
    accessToken: json.data.accessToken,
    csrfCookie: cookies.rollamo_csrf,
    refreshCookie: cookies.rollamo_rt,
  };
}

function authHeaders(
  session: HttpSession,
  origin: string,
  options: { withCsrf?: boolean; csrfOverride?: string; contentType?: string } = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.accessToken}`,
    Origin: origin,
    Cookie: `rollamo_rt=${encodeURIComponent(session.refreshCookie)}; rollamo_csrf=${encodeURIComponent(session.csrfCookie)}`,
  };
  if (options.withCsrf) {
    headers['X-CSRF-Token'] = options.csrfOverride ?? session.csrfCookie;
  }
  if (options.contentType) {
    headers['Content-Type'] = options.contentType;
  }
  return headers;
}

const TEST_ORIGIN = 'http://localhost:5173';
const TEST_PASSWORD = 'Rollamo#Phase2R!2026';

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2r-api-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const storageRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2r-api-uploads-'));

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
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });

  const tableCheck = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  assert.equal(tableCheck.rows[0]?.count, '0');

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

  const dbPerms = await db.select().from(schema.permissions);
  const permIdByKey = new Map(dbPerms.map((p) => [p.key, p.id]));

  for (const roleDef of INITIAL_ROLES) {
    const [role] = await db
      .insert(schema.roles)
      .values({
        code: roleDef.code,
        name: roleDef.name,
        description: roleDef.description,
        isSystem: roleDef.isSystem,
        isActive: true,
      })
      .onConflictDoNothing()
      .returning();
    if (role) {
      const targetKeys =
        roleDef.permissionKeys === '*' ? [...permIdByKey.keys()] : roleDef.permissionKeys;
      await db
        .insert(schema.rolePermissions)
        .values(targetKeys.map((k) => ({ roleId: role.id, permissionId: permIdByKey.get(k)! })))
        .onConflictDoNothing();
    }
  }

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECURE = 'false';
  process.env.STORAGE_TYPE = 'local';
  process.env.UPLOAD_DIR = storageRoot;
  process.env.LOG_LEVEL = 'error';

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/connection.js');
  const { documentSequenceService } = await import(
    '../modules/document-sequences/documentSequence.service.js'
  );
  await documentSequenceService.ensureDefaultsSeeded();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  ctx = {
    pgDir,
    storageRoot,
    pgPort,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl,
  };
});

after(async () => {
  if (!ctx) return;
  const { server, closeAppPool, pool, pgDir, storageRoot } = ctx;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeAppPool().catch(() => {});
  await pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
  await fs.rm(path.dirname(pgDir), { recursive: true, force: true }).catch(() => {});
  await fs.rm(storageRoot, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 2R — Authenticated Real Express API Integration on Isolated PostgreSQL 18', () => {
  it('verifies real login sessions, JWT/CSRF/RBAC, Customers->Quotations->Sales Orders (full & partial), PO docs, schedules, amendments, org isolation, and audit logs', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;
    const now = new Date();
    const passwordHash = await argon2.hash(TEST_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });

    // Organizations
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
        isActive: true,
      })
      .returning();
    const [orgB] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Sister Unit',
        legalName: 'Rollamo Sister Unit Pvt. Ltd.',
        code: 'ROLLAMO-SISTER',
        country: 'India',
        state: 'Maharashtra',
        city: 'Pune',
        defaultCurrency: 'INR',
        isActive: true,
      })
      .returning();

    // Roles & Users (Admin, Creator, Approver, Readonly)
    const dbRoles = await db.select().from(schema.roles);
    const dbPerms = await db.select().from(schema.permissions);
    const roleIdByCode = new Map(dbRoles.map((r) => [r.code, r.id]));
    const permIdByKey = new Map(dbPerms.map((p) => [p.key, p.id]));

    const [creatorRole] = await db
      .insert(schema.roles)
      .values({
        code: 'SO_COMMERCIAL_E2E',
        name: 'SO Commercial E2E Role',
        description: 'Custom non-SUPER_ADMIN SO creator/submitter/confirmer role',
        isSystem: false,
        isActive: true,
      })
      .returning();
    await db.insert(schema.rolePermissions).values(
      [
        'crm.customers.read',
        'quotations.records.read',
        'sales_orders.records.read',
        'sales_orders.records.create',
        'sales_orders.records.update',
        'sales_orders.records.submit',
        'sales_orders.records.confirm',
        'sales_orders.records.hold',
        'sales_orders.records.cancel',
        'sales_orders.records.amend',
        'sales_orders.delivery_schedules.read',
        'sales_orders.delivery_schedules.manage',
        'sales_orders.documents.read',
        'sales_orders.documents.upload',
        'sales_orders.documents.delete',
      ].map((k) => ({ roleId: creatorRole!.id, permissionId: permIdByKey.get(k)! })),
    );

    const [adminUser] = await db
      .insert(schema.users)
      .values({ email: 'admin.e2e@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [creatorUser] = await db
      .insert(schema.users)
      .values({ email: 'creator.e2e@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [approverUser] = await db
      .insert(schema.users)
      .values({ email: 'approver.e2e@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [readonlyUser] = await db
      .insert(schema.users)
      .values({ email: 'readonly.e2e@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();

    await db.insert(schema.userRoles).values([
      { userId: adminUser!.id, roleId: roleIdByCode.get('SUPER_ADMIN')! },
      { userId: creatorUser!.id, roleId: creatorRole!.id },
      { userId: approverUser!.id, roleId: roleIdByCode.get('SALES_DIRECTOR')! },
      { userId: readonlyUser!.id, roleId: roleIdByCode.get('FINANCE_MANAGER')! },
    ]);

    // Seed Customer + Enquiry + RFQ + DFM + Costing + Accepted Quotation
    const [customer] = await db
      .insert(schema.customers)
      .values({
        customerCode: 'CUST-E2E-01',
        name: 'Bharat EV Drives Ltd.',
        legalName: 'Bharat EV Drives Ltd.',
        customerType: 'ACTIVE_CUSTOMER',
        gstin: '24AAACB1234E1Z2',
        billingState: 'Gujarat',
        billingCountry: 'India',
        shippingState: 'Gujarat',
        shippingCountry: 'India',
        currency: 'INR',
        isActive: true,
        createdBy: creatorUser!.id,
      })
      .returning();

    const [contact] = await db
      .insert(schema.customerContacts)
      .values({
        customerId: customer!.id,
        name: 'Priya Shah',
        email: 'priya@bharatev.in',
        phone: '+91-9898989898',
        isPrimary: true,
        isActive: true,
      })
      .returning();

    const [enquiry] = await db
      .insert(schema.enquiries)
      .values({
        enquiryNumber: 'ENQ-2026-000101',
        customerId: customer!.id,
        contactId: contact!.id,
        subject: 'EV Rotor Lamination Pack',
        status: 'WON',
        closedAt: now,
        closedByUserId: creatorUser!.id,
        createdBy: creatorUser!.id,
      })
      .returning();

    const [rfq] = await db
      .insert(schema.rfqs)
      .values({
        rfqNumber: 'RFQ-2026-000101',
        customerId: customer!.id,
        enquiryId: enquiry!.id,
        status: 'QUOTED',
        createdBy: creatorUser!.id,
      })
      .returning();

    const [rfqItem1] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq!.id,
        lineNumber: 1,
        customerPartNumber: 'EV-ROT-01',
        partName: 'EV Rotor Core',
        quantity: '100.000',
        uom: 'NOS',
        status: 'QUOTED',
      })
      .returning();
    const [rfqItem2] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq!.id,
        lineNumber: 2,
        customerPartNumber: 'EV-STAT-02',
        partName: 'EV Stator Core',
        quantity: '40.000',
        uom: 'NOS',
        status: 'QUOTED',
      })
      .returning();

    const rfqItemsList = [rfqItem1!, rfqItem2!];
    const dfmRows: Array<typeof schema.dfmReviews.$inferSelect> = [];
    const costingRows: Array<typeof schema.costingSheets.$inferSelect> = [];
    for (let idx = 0; idx < rfqItemsList.length; idx++) {
      const ri = rfqItemsList[idx]!;
      const [dfm] = await db
        .insert(schema.dfmReviews)
        .values({
          dfmNumber: `DFM-2026-00010${idx + 1}`,
          rfqId: rfq!.id,
          rfqItemId: ri.id,
          reviewCycleNumber: 1,
          noDrawingWaiverReason: 'Phase 2R E2E baseline',
          status: 'APPROVED',
          feasibilityOutcome: 'FEASIBLE',
          riskLevel: 'LOW',
          recommendedMaterial: 'CRNO M19',
          recommendedProcess: 'Progressive Stamping',
          submittedBy: creatorUser!.id,
          submittedAt: now,
          approvedBy: approverUser!.id,
          approvedAt: now,
          createdBy: creatorUser!.id,
          updatedBy: approverUser!.id,
        })
        .returning();
      dfmRows.push(dfm!);

      const unitPrice = idx === 0 ? '150.0000' : '220.0000';
      const [sheet] = await db
        .insert(schema.costingSheets)
        .values({
          costingNumber: `COST-2026-00010${idx + 1}`,
          rfqId: rfq!.id,
          rfqItemId: ri.id,
          dfmReviewId: dfm!.id,
          versionNumber: 1,
          status: 'APPROVED',
          pricingMethod: 'MARKUP_ON_COST',
          targetMarginOrMarkupPct: '20.0000',
          baseQuantity: ri.quantity,
          unitOfMeasure: 'NOS',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          contingencyPct: '0.0000',
          roundingMode: 'HALF_UP',
          roundingStep: '0.0100',
          validityDays: 30,
          paymentTerms: '30 days net',
          deliveryTerms: 'Ex-Works Vadodara',
          leadTimeDays: 30,
          engineeringSnapshotJson: {
            dfmReviewId: dfm!.id,
            dfmNumber: dfm!.dfmNumber,
            reviewCycleNumber: 1,
            feasibilityOutcome: 'FEASIBLE',
            riskLevel: 'LOW',
            recommendedMaterial: 'CRNO M19',
            recommendedProcess: 'Progressive Stamping',
            recommendedToolingType: null,
            surfaceTreatment: null,
            machineClass: 'PRESS-125T',
            cavityCount: 1,
            cycleTimeEstimateSec: '20.00',
            subcontractingRequired: false,
            conditionsSummary: null,
            technicalNotes: null,
            noDrawingWaiverReason: 'Phase 2R E2E baseline',
            targetRevisionId: null,
            revisionCode: null,
            revisionNumber: null,
            drawingType: null,
            documentId: null,
            capturedAt: now.toISOString(),
          },
          totalMfgCostPerUnit: idx === 0 ? '120.0000' : '175.0000',
          recommendedSellingPricePerUnit: unitPrice,
          effectiveMarginPct: '20.0000',
          oneTimeToolingTotal: idx === 0 ? '25000.0000' : '0.0000',
          oneTimeChargesTotal: '0.0000',
          totalBatchSellingValue: idx === 0 ? '15000.0000' : '8800.0000',
          formulaVersion: '1.0.0',
          engineVersion: '2F.1.0',
          calculationHash: crypto.createHash('sha256').update(`phase2r-cost-${idx}`).digest('hex'),
          calculatedAt: now,
          calculatedBy: creatorUser!.id,
          submittedAt: now,
          submittedBy: creatorUser!.id,
          approvedBy: approverUser!.id,
          approvedAt: now,
          createdBy: creatorUser!.id,
          updatedBy: approverUser!.id,
        })
        .returning();
      costingRows.push(sheet!);
    }

    const calc = calculateQuotation({
      organizationId: orgA!.id,
      customerId: customer!.id,
      customerNameSnapshot: customer!.name,
      customerGstinSnapshot: customer!.gstin,
      customerStateSnapshot: 'Gujarat',
      customerCountrySnapshot: 'India',
      issuerLegalNameSnapshot: orgA!.legalName,
      issuerGstinSnapshot: orgA!.gstin,
      issuerStateSnapshot: 'Gujarat',
      issuerCountrySnapshot: 'India',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      headerDiscountType: 'NONE',
      headerDiscountValue: '0.0000',
      roundingStep: '0.0100',
      lines: rfqItemsList.map((ri, idx) => ({
        lineNumber: idx + 1,
        rfqId: rfq!.id,
        rfqItemId: ri.id,
        costingSheetId: costingRows[idx]!.id,
        costingQuantityBreakId: null,
        quotedQuantity: ri.quantity,
        unitSellingPrice: idx === 0 ? '150.0000' : '220.0000',
        lineDiscountPct: '0.0000',
        hsnSacCode: '85030090',
        gstRatePct: '18.0000',
        taxTreatment: 'TAXABLE' as const,
        oneTimeToolingAmount: idx === 0 ? '25000.0000' : '0.0000',
        oneTimeToolingTax:
          idx === 0
            ? {
                taxTreatment: 'TAXABLE' as const,
                hsnSacCode: '82073000',
                gstRatePct: '18.0000',
                discountEligible: false,
              }
            : null,
        oneTimeChargesAmount: '0.0000',
        oneTimeChargesTax: null,
        costingSnapshot: {
          costingSheetId: costingRows[idx]!.id,
          costingNumber: costingRows[idx]!.costingNumber,
          versionNumber: 1,
          customerId: customer!.id,
          rfqId: rfq!.id,
          rfqNumber: rfq!.rfqNumber,
          rfqItemId: ri.id,
          lineNumber: idx + 1,
          customerPartNumber: ri.customerPartNumber,
          partName: ri.partName,
          frozenDescription: ri.description ?? null,
          dfmReviewId: dfmRows[idx]!.id,
          dfmNumber: dfmRows[idx]!.dfmNumber,
          drawingRevisionId: null,
          drawingRevisionCode: 'REV-A',
          isEngineeringValid: true,
          selectedQuantityBreak: null,
          referenceQuantity: ri.quantity,
          unitOfMeasure: 'NOS',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          unitSellingPrice: idx === 0 ? '150.0000' : '220.0000',
          totalReferenceSellingValue: idx === 0 ? '15000.0000' : '8800.0000',
          effectiveMarginPct: '20.0000',
          oneTimeToolingTotal: idx === 0 ? '25000.0000' : '0.0000',
          oneTimeChargesTotal: '0.0000',
          validityDays: 30,
          paymentTerms: '30 days net',
          deliveryTerms: 'Ex-Works Vadodara',
          leadTimeDays: 30,
          assumptions: null,
          approvedBy: approverUser!.id,
          approvedAt: now,
          calculationHash: costingRows[idx]!.calculationHash!,
          formulaVersion: '1.0.0',
          engineVersion: '2F.1.0',
        },
      })),
    });

    const [quoteHeader] = await db
      .insert(schema.quotationHeaders)
      .values({
        organizationId: orgA!.id,
        customerId: customer!.id,
        contactId: contact!.id,
        primaryRfqId: rfq!.id,
        quotationNumber: 'QT-2026-000101',
        revisionNumber: 1,
        displayNumber: 'QT-2026-000101 R01',
        status: 'DRAFT',
        customerNameSnapshot: customer!.name,
        customerGstinSnapshot: customer!.gstin,
        customerStateSnapshot: 'Gujarat',
        customerCountrySnapshot: 'India',
        contactNameSnapshot: contact!.name,
        contactEmailSnapshot: contact!.email,
        issuerLegalNameSnapshot: orgA!.legalName,
        issuerGstinSnapshot: orgA!.gstin,
        issuerStateSnapshot: 'Gujarat',
        issuerCountrySnapshot: 'India',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        validityDays: 30,
        taxRegime: 'GST',
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        headerDiscountType: 'NONE',
        headerDiscountValue: '0.0000',
        linesSubtotal: calc.header.linesSubtotal,
        oneTimeToolingSubtotal: calc.header.oneTimeToolingSubtotal,
        oneTimeChargesSubtotal: calc.header.oneTimeChargesSubtotal,
        discountTotal: calc.header.discountTotal,
        taxableSubtotal: calc.header.taxableSubtotal,
        cgstTotal: calc.header.cgstTotal,
        sgstTotal: calc.header.sgstTotal,
        igstTotal: calc.header.igstTotal,
        taxTotal: calc.header.taxTotal,
        roundingAdjustment: calc.header.roundingAdjustment,
        grandTotal: calc.header.grandTotal,
        calculationHash: calc.calculationHash,
        calculatedAt: now,
        calculatedBy: creatorUser!.id,
        createdBy: creatorUser!.id,
        updatedBy: creatorUser!.id,
      })
      .returning();

    const qItemsInserted = await db
      .insert(schema.quotationItems)
      .values(
        calc.lines.map((cl, i) => {
          const ri = rfqItemsList[i]!;
          return {
            quotationId: quoteHeader!.id,
            rfqId: rfq!.id,
            rfqItemId: cl.rfqItemId,
            costingSheetId: cl.costingSheetId,
            costingQuantityBreakId: null,
            dfmReviewId: dfmRows[i]!.id,
            drawingRevisionId: null,
            lineNumber: cl.lineNumber,
            customerPartNumber: ri.customerPartNumber,
            partName: ri.partName,
            frozenDescription: ri.description,
            drawingReference: `DWG-${i + 1}`,
            drawingRevisionCode: 'REV-A',
            uom: 'NOS',
            dfmNumber: dfmRows[i]!.dfmNumber,
            sourceCostingNumber: costingRows[i]!.costingNumber,
            sourceCostingVersion: 1,
            sourceReferenceQty: cl.quotedQuantity,
            sourceCalculationHash: costingRows[i]!.calculationHash!,
            sourceFormulaVersion: '1.0.0',
            sourceEngineVersion: '2F.1.0',
            sourceApprovedBy: approverUser!.id,
            sourceApprovedAt: now,
            quotedQuantity: cl.quotedQuantity,
            unitSellingPrice: cl.unitSellingPrice,
            lineDiscountPct: cl.lineDiscountPct,
            oneTimeToolingAmount: cl.oneTimeToolingAmount,
            oneTimeChargesAmount: '0.0000',
            hsnSacCode: cl.hsnSacCode,
            gstRatePct: cl.gstRatePct,
            taxableAmount: cl.taxableAmount,
            taxAmount: cl.taxAmount,
            lineTotal: cl.lineTotal,
          };
        }),
      )
      .returning();

    const toolingComp = calc.lines[0]!.components.find((c) => c.componentKind === 'ONE_TIME_TOOLING')!;
    await db.insert(schema.quotationItemCharges).values({
      quotationId: quoteHeader!.id,
      quotationItemId: qItemsInserted[0]!.id,
      chargeOrder: 1,
      chargeCategory: 'TOOLING',
      description: 'Carbide Die Setup',
      amount: toolingComp.grossAmount,
      hsnSacCode: toolingComp.hsnSacCode,
      taxTreatment: toolingComp.taxTreatment,
      gstRatePct: toolingComp.gstRatePct,
      discountEligible: toolingComp.discountEligible,
      allocatedHeaderDiscount: toolingComp.allocatedHeaderDiscount,
      taxableAmount: toolingComp.taxableAmount,
      cgstAmount: toolingComp.cgstAmount,
      sgstAmount: toolingComp.sgstAmount,
      igstAmount: toolingComp.igstAmount,
      taxAmount: toolingComp.taxAmount,
      chargeTotal: toolingComp.totalAmount,
    });

    await db.insert(schema.quotationTerms).values([
      {
        quotationId: quoteHeader!.id,
        clauseOrder: 1,
        category: 'PAYMENT',
        title: 'Payment',
        body: '30 days net',
      },
      {
        quotationId: quoteHeader!.id,
        clauseOrder: 2,
        category: 'DELIVERY',
        title: 'Delivery',
        body: 'Ex-Works Vadodara',
      },
    ]);

    // Advance Quotation to ISSUED -> attach Official PDF -> ACCEPTED via valid trigger path
    await db
      .update(schema.quotationHeaders)
      .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: now, submittedBy: creatorUser!.id })
      .where(eq(schema.quotationHeaders.id, quoteHeader!.id));
    await db
      .update(schema.quotationHeaders)
      .set({ status: 'APPROVED', approvedAt: now, approvedBy: approverUser!.id })
      .where(eq(schema.quotationHeaders.id, quoteHeader!.id));
    await db
      .update(schema.quotationHeaders)
      .set({
        status: 'ISSUED',
        issueDate: '2026-06-10',
        validUntil: '2026-07-10',
        issuedAt: now,
        issuedBy: creatorUser!.id,
      })
      .where(eq(schema.quotationHeaders.id, quoteHeader!.id));

    const [officialQuoteDoc] = await db
      .insert(schema.documents)
      .values({
        originalFilename: 'QT-2026-000101_Official.pdf',
        storageProvider: 'local',
        storageKey: `qt/${crypto.randomUUID()}`,
        mimeType: 'application/pdf',
        fileSizeBytes: 2048,
        sha256Checksum: 'b'.repeat(64),
        uploadedBy: creatorUser!.id,
        isActive: true,
      })
      .returning();
    await db.insert(schema.quotationDocuments).values({
      quotationId: quoteHeader!.id,
      documentId: officialQuoteDoc!.id,
      documentKind: 'QUOTATION_PDF',
      revisionNumber: 1,
      generatedBy: creatorUser!.id,
      isOfficialIssuedCopy: true,
    });

    await db
      .update(schema.quotationHeaders)
      .set({
        status: 'ACCEPTED',
        acceptedAt: now,
        acceptedBy: creatorUser!.id,
        customerPoReference: 'BEV-PO-777',
        customerAcceptanceDate: '2026-06-12',
      })
      .where(eq(schema.quotationHeaders.id, quoteHeader!.id));

    // Real HTTP authentication sessions via /api/v1/auth/login
    const adminSession = await loginSession(baseUrl, TEST_ORIGIN, 'admin.e2e@rollamo.in', TEST_PASSWORD);
    const creatorSession = await loginSession(baseUrl, TEST_ORIGIN, 'creator.e2e@rollamo.in', TEST_PASSWORD);
    const approverSession = await loginSession(baseUrl, TEST_ORIGIN, 'approver.e2e@rollamo.in', TEST_PASSWORD);
    const readonlySession = await loginSession(baseUrl, TEST_ORIGIN, 'readonly.e2e@rollamo.in', TEST_PASSWORD);

    // 1. Unauthenticated returns 401
    assert.equal((await fetch(`${baseUrl}/api/v1/sales-orders`)).status, 401);

    // 2. Customer & Quotation reads with authenticated session
    const custRes = await fetch(`${baseUrl}/api/v1/customers/${customer!.id}`, {
      headers: authHeaders(creatorSession, TEST_ORIGIN),
    });
    assert.equal(custRes.status, 200);
    const qtRes = await fetch(`${baseUrl}/api/v1/quotations/${quoteHeader!.id}`, {
      headers: authHeaders(creatorSession, TEST_ORIGIN),
    });
    assert.equal(qtRes.status, 200);

    // 3. Invalid CSRF rejected (403)
    const badCsrf = await fetch(`${baseUrl}/api/v1/sales-orders`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, {
        withCsrf: true,
        csrfOverride: 'tampered-csrf',
        contentType: 'application/json',
      }),
      body: JSON.stringify({ customerId: customer!.id, quotationId: quoteHeader!.id }),
    });
    assert.equal(badCsrf.status, 403);

    // 4. Unauthorized FINANCE_MANAGER cannot create SO or upload docs (403)
    const readonlyCreate = await fetch(`${baseUrl}/api/v1/sales-orders`, {
      method: 'POST',
      headers: authHeaders(readonlySession, TEST_ORIGIN, {
        withCsrf: true,
        contentType: 'application/json',
      }),
      body: JSON.stringify({ customerId: customer!.id, quotationId: quoteHeader!.id }),
    });
    assert.equal(readonlyCreate.status, 403);

    // 5. Partial conversion #1: 60.000 of item1 (with tooling) + 40.000 of item2
    const so1Res = await fetch(`${baseUrl}/api/v1/sales-orders`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, {
        withCsrf: true,
        contentType: 'application/json',
      }),
      body: JSON.stringify({
        customerId: customer!.id,
        quotationId: quoteHeader!.id,
        customerPoNumber: 'BEV-PO-777-A',
        customerPoDate: '2026-06-12',
        items: [
          {
            quotationItemId: qItemsInserted[0]!.id,
            orderedQuantity: '60.000',
            includeOneTimeCharges: true,
          },
          {
            quotationItemId: qItemsInserted[1]!.id,
            orderedQuantity: '40.000',
          },
        ],
      }),
    });
    assert.equal(so1Res.status, 201);
    const so1 = ((await so1Res.json()) as { data: any }).data;
    assert.equal(so1.header.status, 'DRAFT');

    // Over-conversion attempt (> remaining 40.000) returns 409
    const overRes = await fetch(`${baseUrl}/api/v1/sales-orders`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, {
        withCsrf: true,
        contentType: 'application/json',
      }),
      body: JSON.stringify({
        customerId: customer!.id,
        quotationId: quoteHeader!.id,
        items: [{ quotationItemId: qItemsInserted[0]!.id, orderedQuantity: '50.000' }],
      }),
    });
    assert.equal(overRes.status, 409);

    // Partial conversion #2: remaining 40.000 without duplicating one-time charge
    const so2Res = await fetch(`${baseUrl}/api/v1/sales-orders`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, {
        withCsrf: true,
        contentType: 'application/json',
      }),
      body: JSON.stringify({
        customerId: customer!.id,
        quotationId: quoteHeader!.id,
        customerPoNumber: 'BEV-PO-777-B',
        customerPoDate: '2026-06-12',
        items: [{ quotationItemId: qItemsInserted[0]!.id, orderedQuantity: '40.000' }],
      }),
    });
    assert.equal(so2Res.status, 201);
    const so2 = ((await so2Res.json()) as { data: any }).data;
    assert.equal(so2.items[0].charges.length, 0);

    // 6. Delivery Schedules on SO1
    const schedBad = await fetch(
      `${baseUrl}/api/v1/sales-orders/${so1.header.id}/items/${so1.items[0].id}/delivery-schedules`,
      {
        method: 'PUT',
        headers: authHeaders(creatorSession, TEST_ORIGIN, {
          withCsrf: true,
          contentType: 'application/json',
        }),
        body: JSON.stringify({
          schedules: [
            { scheduleNumber: 1, scheduledQuantity: '65.000', requestedDeliveryDate: '2026-07-10' },
          ],
        }),
      },
    );
    assert.equal(schedBad.status, 400);

    const schedOk = await fetch(
      `${baseUrl}/api/v1/sales-orders/${so1.header.id}/items/${so1.items[0].id}/delivery-schedules`,
      {
        method: 'PUT',
        headers: authHeaders(creatorSession, TEST_ORIGIN, {
          withCsrf: true,
          contentType: 'application/json',
        }),
        body: JSON.stringify({
          schedules: [
            { scheduleNumber: 1, scheduledQuantity: '30.000', requestedDeliveryDate: '2026-07-10' },
            { scheduleNumber: 2, scheduledQuantity: '30.000', requestedDeliveryDate: '2026-07-20' },
          ],
        }),
      },
    );
    assert.equal(schedOk.status, 200);

    // 7. Customer PO Document Upload + Preview + Download
    const poForm = new FormData();
    poForm.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'], { type: 'application/pdf' }), 'bev-po-777a.pdf');
    const poUploadRes = await fetch(
      `${baseUrl}/api/v1/sales-orders/${so1.header.id}/documents?documentKind=CUSTOMER_PO`,
      {
        method: 'POST',
        headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true }),
        body: poForm,
      },
    );
    assert.equal(poUploadRes.status, 201);
    const poDoc = ((await poUploadRes.json()) as { data: { documentId: string } }).data;

    const dlRes = await fetch(
      `${baseUrl}/api/v1/sales-orders/${so1.header.id}/documents/${poDoc.documentId}/download`,
      { headers: authHeaders(readonlySession, TEST_ORIGIN) },
    );
    assert.equal(dlRes.status, 200);

    const pdfPreview = await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/pdf/preview`, {
      headers: authHeaders(readonlySession, TEST_ORIGIN),
    });
    assert.equal(pdfPreview.status, 200);
    assert.equal(pdfPreview.headers.get('content-type'), 'application/pdf');

    // 8. Lifecycle: Submit -> Creator self-approval blocked (403) -> Distinct Approve -> Confirm -> Hold -> Resume
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/submit`, {
          method: 'POST',
          headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
          body: JSON.stringify({ remarks: 'Submit SO1' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/approve`, {
          method: 'POST',
          headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
          body: JSON.stringify({ approvalNotes: 'Attempt self-approve' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/approve`, {
          method: 'POST',
          headers: authHeaders(approverSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
          body: JSON.stringify({ approvalNotes: 'Approved SO1' }),
        })
      ).status,
      200,
    );
    const confirmedRes = await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/confirm`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
      body: JSON.stringify({ committedDeliveryDate: '2026-07-15' }),
    });
    assert.equal(confirmedRes.status, 200);
    const confirmedSo1 = ((await confirmedRes.json()) as { data: any }).data;
    assert.equal(confirmedSo1.header.status, 'CONFIRMED');
    assert.ok(confirmedSo1.documents.some((d: any) => d.documentKind === 'SO_CONFIRMATION_PDF' && d.isOfficialConfirmation));

    // Hold -> Resume
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/hold`, {
          method: 'POST',
          headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
          body: JSON.stringify({ reason: 'Customer drawing clarification hold' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/resume`, {
          method: 'POST',
          headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
          body: JSON.stringify({ remarks: 'Clarification resolved' }),
        })
      ).status,
      200,
    );

    // 9. Amendments & Revisions (R01 -> R02, immutable R01 history retained)
    const existingScheds = confirmedSo1.items[0].deliverySchedules as Array<{ id: string; scheduleNumber: number }>;
    const sched1Id = existingScheds.find((s) => s.scheduleNumber === 1)?.id ?? null;
    const sched2Id = existingScheds.find((s) => s.scheduleNumber === 2)?.id ?? null;
    const amendReq = await fetch(`${baseUrl}/api/v1/sales-orders/${so1.header.id}/amendments`, {
      method: 'POST',
      headers: authHeaders(creatorSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
      body: JSON.stringify({
        amendmentReason: 'Customer reduced lot size for item 1',
        items: [{ salesOrderItemId: so1.items[0].id, orderedQuantity: '55.000' }],
        deliverySchedules: [
          {
            salesOrderItemId: so1.items[0].id,
            scheduleId: sched1Id,
            scheduleNumber: 1,
            scheduledQuantity: '30.000',
            requestedDeliveryDate: '2026-07-10',
          },
          {
            salesOrderItemId: so1.items[0].id,
            scheduleId: sched2Id,
            scheduleNumber: 2,
            scheduledQuantity: '25.000',
            requestedDeliveryDate: '2026-07-22',
          },
        ],
      }),
    });
    assert.equal(amendReq.status, 201);
    const amendment = ((await amendReq.json()) as { data: { id: string } }).data;

    const amendApprove = await fetch(
      `${baseUrl}/api/v1/sales-orders/${so1.header.id}/amendments/${amendment.id}/approve`,
      {
        method: 'POST',
        headers: authHeaders(approverSession, TEST_ORIGIN, { withCsrf: true, contentType: 'application/json' }),
        body: JSON.stringify({ reviewNotes: 'Approved revision R02' }),
      },
    );
    assert.equal(amendApprove.status, 200);
    const revised = ((await amendApprove.json()) as { data: any }).data;
    assert.equal(revised.header.currentRevisionNumber, 2);
    assert.ok(revised.revisions.some((r: any) => r.revisionNumber === 1));
    assert.ok(revised.revisions.some((r: any) => r.revisionNumber === 2));

    // 10. Org isolation returns 404 for foreign org SO
    const foreignId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO sales_order_headers (
         id, organization_id, customer_id, quotation_id, sales_order_number, display_number,
         order_date, quotation_number_snapshot, quotation_revision_snapshot,
         quotation_display_number_snapshot, quotation_calculation_hash_snapshot,
         customer_name_snapshot, issuer_legal_name_snapshot, currency_code,
         exchange_rate_to_inr, tax_regime, calculation_hash
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         '2026-06-12', 'QT-ORG-B', 1, 'QT-ORG-B R01', $7,
         'Sister Unit Cust', 'Sister Co', 'INR', '1.000000', 'GST', $7
       )`,
      [foreignId, orgB!.id, customer!.id, quoteHeader!.id, 'SO-B-1', 'SO-B-1 R01', 'c'.repeat(64)],
    );
    const foreignGet = await fetch(`${baseUrl}/api/v1/sales-orders/${foreignId}`, {
      headers: authHeaders(creatorSession, TEST_ORIGIN),
    });
    assert.equal(foreignGet.status, 404);

    // 11. Audit logs recorded cleanly
    const auditRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs?module=sales_orders&limit=50`, {
      headers: authHeaders(adminSession, TEST_ORIGIN),
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { data: Array<{ action: string }> };
    const actions = new Set(auditJson.data.map((a) => a.action));
    for (const expectedAction of [
      'SALES_ORDER_CREATED_FROM_QUOTATION',
      'SALES_ORDER_SCHEDULES_UPDATED',
      'SALES_ORDER_DOCUMENT_REGISTERED',
      'SALES_ORDER_SUBMITTED',
      'SALES_ORDER_APPROVED',
      'SALES_ORDER_CONFIRMED',
      'SALES_ORDER_HELD',
      'SALES_ORDER_RESUMED',
      'SALES_ORDER_AMENDMENT_REQUESTED',
      'SALES_ORDER_AMENDMENT_APPROVED',
    ]) {
      assert.ok(actions.has(expectedAction), `Missing audit action ${expectedAction}`);
    }
  });
});
