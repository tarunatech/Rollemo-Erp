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
const TEST_PASSWORD = 'Rollamo#Module22!2026';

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
let salesOrderItem2Id = '';
let vendorId = '';
let poId = '';
let poLineId = '';
let grnId = '';
let grnLineId = '';
let financeSess: HttpSession;
let superAdminSess: HttpSession;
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
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m22-pg-'));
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
      name: 'Rollamo Test Org',
      legalName: 'Rollamo Die & Tool Pvt. Ltd.',
      code: 'ROLLAMO-M22',
      gstin: '24AAACR5055K1Z1',
      country: 'India',
      state: 'Gujarat',
      city: 'Vadodara',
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

  await createUser('finance@rollamo.test', 'Finance Mgr', 'FINANCE_MANAGER');
  const adminUser = await createUser('admin@rollamo.test', 'Super Admin', 'SUPER_ADMIN');
  await createUser('emp@rollamo.test', 'Basic Emp', 'EMPLOYEE');

  // Seed Customer, RFQ, Quotation, Sales Order (CONFIRMED)
  const [cust] = await db
    .insert(schema.customers)
    .values({
      customerCode: 'CUST-M22-01',
      name: 'Acme Motors',
      legalName: 'Acme Motors Pvt Ltd',
      customerType: 'ACTIVE_CUSTOMER',
      gstin: '27AAACA1234A1Z5',
      billingState: 'Maharashtra',
      billingCountry: 'India',
      isActive: true,
    })
    .returning();
  customerId = cust!.id;

  const [rfq] = await db
    .insert(schema.rfqs)
    .values({
      rfqNumber: 'RFQ-2026-000001',
      customerId,
      status: 'QUOTED',
    })
    .returning();
  const [rfqItem] = await db
    .insert(schema.rfqItems)
    .values({
      rfqId: rfq!.id,
      lineNumber: 1,
      customerPartNumber: 'PART-M22-01',
      partName: 'Precision Drive Shaft',
      quantity: '10.000',
      uom: 'NOS',
      status: 'QUOTED',
    })
    .returning();
  const [rfqItem2] = await db
    .insert(schema.rfqItems)
    .values({
      rfqId: rfq!.id,
      lineNumber: 2,
      customerPartNumber: 'CP-M22-EXP',
      partName: 'Export Shaft',
      quantity: '10.000',
      uom: 'NOS',
      status: 'QUOTED',
    })
    .returning();
  const now = new Date();
  const [dfm] = await db
    .insert(schema.dfmReviews)
    .values({
      dfmNumber: 'DFM-2026-000001',
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      reviewCycleNumber: 1,
      noDrawingWaiverReason: 'Test waiver',
      status: 'APPROVED',
      feasibilityOutcome: 'FEASIBLE',
      recommendedMaterial: 'EN1A',
      recommendedProcess: 'CNC',
      riskLevel: 'LOW',
      submittedAt: now,
      submittedBy: adminUser.id,
      approvedAt: now,
      approvedBy: adminUser.id,
      createdBy: adminUser.id,
      updatedBy: adminUser.id,
    })
    .returning();
  const [dfm2] = await db
    .insert(schema.dfmReviews)
    .values({
      dfmNumber: 'DFM-2026-000002',
      rfqId: rfq!.id,
      rfqItemId: rfqItem2!.id,
      reviewCycleNumber: 1,
      noDrawingWaiverReason: 'Test waiver 2',
      status: 'APPROVED',
      feasibilityOutcome: 'FEASIBLE',
      recommendedMaterial: 'EN1A',
      recommendedProcess: 'CNC',
      riskLevel: 'LOW',
      submittedAt: now,
      submittedBy: adminUser.id,
      approvedAt: now,
      approvedBy: adminUser.id,
      createdBy: adminUser.id,
      updatedBy: adminUser.id,
    })
    .returning();
  const [costSheet] = await db
    .insert(schema.costingSheets)
    .values({
      costingNumber: 'COST-2026-000001',
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      dfmReviewId: dfm!.id,
      versionNumber: 1,
      status: 'APPROVED',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '10.000',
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
      totalMfgCostPerUnit: '750.0000',
      recommendedSellingPricePerUnit: '1000.0000',
      effectiveMarginPct: '25.0000',
      oneTimeToolingTotal: '0.0000',
      oneTimeChargesTotal: '0.0000',
      totalBatchSellingValue: '10000.0000',
      formulaVersion: '1.0.0',
      engineVersion: '2F.1.0',
      calculationHash: 'c'.repeat(64),
      calculatedAt: now,
      calculatedBy: adminUser.id,
      submittedAt: now,
      submittedBy: adminUser.id,
      approvedAt: now,
      approvedBy: adminUser.id,
      createdBy: adminUser.id,
      updatedBy: adminUser.id,
    })
    .returning();
  const [costSheet2] = await db
    .insert(schema.costingSheets)
    .values({
      costingNumber: 'COST-2026-000002',
      rfqId: rfq!.id,
      rfqItemId: rfqItem2!.id,
      dfmReviewId: dfm2!.id,
      versionNumber: 1,
      status: 'APPROVED',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '10.000',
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
      engineeringSnapshotJson: { dfmReviewId: dfm2!.id, dfmNumber: dfm2!.dfmNumber } as never,
      totalMfgCostPerUnit: '75.0000',
      recommendedSellingPricePerUnit: '100.0000',
      effectiveMarginPct: '25.0000',
      oneTimeToolingTotal: '0.0000',
      oneTimeChargesTotal: '0.0000',
      totalBatchSellingValue: '1000.0000',
      formulaVersion: '1.0.0',
      engineVersion: '2F.1.0',
      calculationHash: 'd'.repeat(64),
      calculatedAt: now,
      calculatedBy: adminUser.id,
      submittedAt: now,
      submittedBy: adminUser.id,
      approvedAt: now,
      approvedBy: adminUser.id,
      createdBy: adminUser.id,
      updatedBy: adminUser.id,
    })
    .returning();
  const [qt] = await db
    .insert(schema.quotationHeaders)
    .values({
      organizationId: orgId,
      customerId,
      rfqId: rfq!.id,
      quotationNumber: 'QT-2026-000001',
      revisionNumber: 1,
      displayNumber: 'QT-2026-000001 R01',
      status: 'DRAFT',
      quoteDate: '2026-01-15',
      validUntil: '2026-12-31',
      customerNameSnapshot: 'Acme Motors Pvt Ltd',
      issuerLegalNameSnapshot: 'Rollamo Die & Tool Pvt. Ltd.',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTER_STATE',
      placeOfSupplyState: 'Maharashtra',
      calculationHash: 'a'.repeat(64),
    } as never)
    .returning();
  const [qtItem] = await db
    .insert(schema.quotationItems)
    .values({
      quotationId: qt!.id,
      lineNumber: 1,
      rfqId: rfq!.id,
      rfqItemId: rfqItem!.id,
      costingSheetId: costSheet!.id,
      dfmReviewId: dfm!.id,
      customerPartNumber: 'PART-M22-01',
      partName: 'Precision Drive Shaft',
      uom: 'NOS',
      dfmNumber: dfm!.dfmNumber,
      sourceCostingNumber: costSheet!.costingNumber,
      sourceCostingVersion: 1,
      sourceReferenceQty: '10.000',
      sourceCalculationHash: costSheet!.calculationHash,
      sourceFormulaVersion: '1.0.0',
      sourceEngineVersion: '2F.1.0',
      sourceApprovedBy: adminUser.id,
      sourceApprovedAt: now,
      quotedQuantity: '20.000',
      unitSellingPrice: '1000.0000',
      lineDiscountPct: '0.0000',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  const [qtItem2] = await db
    .insert(schema.quotationItems)
    .values({
      quotationId: qt!.id,
      lineNumber: 2,
      rfqId: rfq!.id,
      rfqItemId: rfqItem2!.id,
      costingSheetId: costSheet2!.id,
      dfmReviewId: dfm2!.id,
      customerPartNumber: 'CP-M22-EXP',
      partName: 'Export Shaft',
      uom: 'NOS',
      dfmNumber: dfm2!.dfmNumber,
      sourceCostingNumber: costSheet2!.costingNumber,
      sourceCostingVersion: 1,
      sourceReferenceQty: '10.000',
      sourceCalculationHash: costSheet!.calculationHash,
      sourceFormulaVersion: '1.0.0',
      sourceEngineVersion: '2F.1.0',
      sourceApprovedBy: adminUser.id,
      sourceApprovedAt: now,
      quotedQuantity: '10.000',
      unitSellingPrice: '100.0000',
      lineDiscountPct: '0.0000',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: now })
    .where(sql`id = ${qt!.id}`);
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'APPROVED', approvedAt: now, approvedBy: adminUser.id })
    .where(sql`id = ${qt!.id}`);
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'ISSUED', issuedAt: now, issueDate: '2026-01-15' })
    .where(sql`id = ${qt!.id}`);
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'ACCEPTED', acceptedAt: now })
    .where(sql`id = ${qt!.id}`);

  const [so] = await db
    .insert(schema.salesOrderHeaders)
    .values({
      organizationId: orgId,
      customerId,
      quotationId: qt!.id,
      salesOrderNumber: 'SO-2026-000001',
      currentRevisionNumber: 1,
      displayNumber: 'SO-2026-000001 R01',
      status: 'DRAFT',
      customerPoNumber: 'CPO-M22-100',
      customerPoDate: '2026-01-20',
      orderDate: '2026-01-20',
      quotationNumberSnapshot: 'QT-2026-000001',
      quotationRevisionSnapshot: 1,
      quotationDisplayNumberSnapshot: 'QT-2026-000001 R01',
      quotationCalculationHashSnapshot: 'a'.repeat(64),
      customerNameSnapshot: 'Acme Motors Pvt Ltd',
      customerGstinSnapshot: '27AAACA1234A1Z5',
      issuerLegalNameSnapshot: 'Rollamo Die & Tool Pvt. Ltd.',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTER_STATE',
      placeOfSupplyState: 'Maharashtra',
      calculationHash: 'b'.repeat(64),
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
      customerPartNumber: 'PART-M22-01',
      partName: 'Precision Drive Shaft',
      uom: 'NOS',
      dfmNumber: dfm!.dfmNumber,
      sourceCostingNumber: costSheet!.costingNumber,
      sourceCostingVersion: 1,
      sourceQuotationQty: '10.000',
      orderedQuantity: '10.000',
      unitSellingPrice: '1000.0000',
      lineDiscountPct: '0.0000',
      hsnSacCode: '84831099',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  salesOrderItemId = soItem!.id;
  const [soItem2] = await db
    .insert(schema.salesOrderItems)
    .values({
      salesOrderId,
      lineNumber: 2,
      quotationId: qt!.id,
      quotationItemId: qtItem2!.id,
      rfqId: rfq!.id,
      rfqItemId: rfqItem2!.id,
      costingSheetId: costSheet2!.id,
      dfmReviewId: dfm2!.id,
      customerPartNumber: 'CP-M22-EXP',
      partName: 'Export Shaft',
      uom: 'NOS',
      dfmNumber: dfm2!.dfmNumber,
      sourceCostingNumber: costSheet2!.costingNumber,
      sourceCostingVersion: 1,
      sourceQuotationQty: '10.000',
      orderedQuantity: '10.000',
      unitSellingPrice: '100.0000',
      lineDiscountPct: '0.0000',
      hsnSacCode: '84831099',
      taxTreatment: 'TAXABLE',
      gstRatePct: '18.0000',
    } as never)
    .returning();
  salesOrderItem2Id = soItem2!.id;
  await db
    .update(schema.salesOrderHeaders)
    .set({
      status: 'PENDING_APPROVAL',
      submittedAt: new Date(),
    })
    .where(sql`id = ${salesOrderId}`);
  await db
    .update(schema.salesOrderHeaders)
    .set({
      status: 'CONFIRMED',
      approvedAt: new Date(),
      confirmedAt: new Date(),
    })
    .where(sql`id = ${salesOrderId}`);

  // Seed Vendor, PO, and QC-Accepted GRN (partial accepted: 6 accepted, 2 rejected, 2 quarantined)
  const [cat] = await db
    .insert(schema.vendorCategories)
    .values({ code: 'RAW_MATERIAL_SUPPLIER', name: 'Raw Material Supplier', isSystem: true })
    .returning();
  const [vend] = await db
    .insert(schema.vendors)
    .values({
      vendorCode: 'VND-00001',
      legalName: 'Chaand International',
      displayName: 'Chaand International',
      categoryId: cat!.id,
      gstin: '27AMYPS5707J1Z5',
      status: 'ACTIVE',
    })
    .returning();
  vendorId = vend!.id;
  await db.insert(schema.vendorAddresses).values({
    vendorId,
    addressType: 'REGISTERED',
    addressLine1: 'Khetwadi 12 Lane',
    country: 'India',
    state: 'Maharashtra',
    city: 'Mumbai',
    pinCode: '400004',
    isDefault: true,
  });

  const [rm] = await db
    .insert(schema.rawMaterials)
    .values({ materialGrade: 'EN1A', materialNumber: '1.0715', isActive: true })
    .returning();
  const [rmSize] = await db
    .insert(schema.rawMaterialSizes)
    .values({ rawMaterialId: rm!.id, sizeLabel: 'Ø25.00', normalizedSize: '25.00', isActive: true })
    .returning();
  const [po] = await db
    .insert(schema.purchaseOrders)
    .values({
      organizationId: orgId,
      poNumber: 'PO-2026-000001',
      status: 'PARTIALLY_RECEIVED',
      vendorId,
      vendorCodeSnapshot: 'VND-00001',
      vendorNameSnapshot: 'Chaand International',
      vendorGstinSnapshot: '27AMYPS5707J1Z5',
      currencyCode: 'INR',
      orderDate: '2026-01-10',
      createdBy: adminUser.id,
    })
    .returning();
  poId = po!.id;
  const [poLine] = await db
    .insert(schema.purchaseOrderLines)
    .values({
      organizationId: orgId,
      purchaseOrderId: poId,
      lineNumber: 1,
      itemKind: 'RAW_MATERIAL_SIZE',
      rawMaterialId: rm!.id,
      rawMaterialSizeId: rmSize!.id,
      itemKey: 'RM:EN1A',
      itemCodeSnapshot: 'EN1A-25',
      itemNameSnapshot: 'EN1A Bright Bar 25mm',
      uom: 'KG',
      orderedQty: '10.0000',
      receivedQty: '10.0000',
      unitPrice: '500.0000',
      taxPct: '18.0000',
      lineSubtotal: '5000.0000',
      lineTaxable: '5000.0000',
      lineTax: '900.0000',
      lineTotal: '5900.0000',
    })
    .returning();
  poLineId = poLine!.id;
  const [grn] = await db
    .insert(schema.goodsReceiptNotes)
    .values({
      organizationId: orgId,
      grnNumber: 'GRN-2026-000001',
      purchaseOrderId: poId,
      vendorId,
      vendorCodeSnapshot: 'VND-00001',
      vendorNameSnapshot: 'Chaand International',
      status: 'PARTIALLY_ACCEPTED',
      qcOverallStatus: 'PARTIALLY_ACCEPTED',
      receivedDate: '2026-01-12',
      receivedByUserId: adminUser.id,
    })
    .returning();
  grnId = grn!.id;
  const [grnLine] = await db
    .insert(schema.goodsReceiptNoteLines)
    .values({
      organizationId: orgId,
      grnId,
      lineNumber: 1,
      purchaseOrderLineId: poLineId,
      itemKind: 'RAW_MATERIAL_SIZE',
      itemKey: 'RM:EN1A',
      itemCodeSnapshot: 'EN1A-25',
      itemNameSnapshot: 'EN1A Bright Bar 25mm',
      uom: 'KG',
      receivedQty: '10.0000',
      acceptedQty: '6.0000',
      rejectedQty: '2.0000',
      quarantinedQty: '2.0000',
      unitCostSnapshot: '500.0000',
      qcStatus: 'PARTIALLY_ACCEPTED',
    })
    .returning();
  grnLineId = grnLine!.id;

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.COOKIE_SECRET = '9f2c7b1e4d8a3f0c5b6e7d8a9c0f1e2d3b4a5c6d7e8f9a0b1c2d3e4f5a6b7c8d';
  process.env.JWT_ACCESS_SECRET = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b';

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/connection.js');
  const app = createApp();
  const port = await findFreeLoopbackPort();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${port}`;

  financeSess = await loginSession(baseUrl, 'finance@rollamo.test');
  superAdminSess = await loginSession(baseUrl, 'admin@rollamo.test');
  noPermSess = await loginSession(baseUrl, 'emp@rollamo.test');

  ctx = { baseTempDir, pgDir, pool, db, server, closeAppPool: closeDatabasePool, baseUrl };
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool();
  await ctx.pool.end();
  execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 22 — Finance & GST PostgreSQL Runtime Integration', () => {
  it('supports partial Sales Invoice creation, prevents concurrent over-invoicing, enforces DB immutability on SENT, and generates PDF', async () => {
    // 1. Create partial Sales Invoice for 6 of 10 units
    const inv1 = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
      salesOrderId,
      invoiceType: 'DOMESTIC_GST',
      invoiceDate: '2026-02-01',
      dueDate: '2026-02-15',
      lines: [{ salesOrderItemId, quantity: '6.000', gstRatePct: '18.0000' }],
    });
    assert.equal(inv1.status, 201);
    assert.equal(inv1.json.data.header.gstSupplyType, 'INTER_STATE');
    assert.equal(inv1.json.data.header.grandTotal, '7080.0000');

    // 2. Concurrent requests for 4 units each (only 4 remaining -> 1 succeeds 201, 1 fails 409)
    const [c1, c2] = await Promise.all([
      apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
        salesOrderId,
        invoiceType: 'DOMESTIC_GST',
        invoiceDate: '2026-02-02',
        lines: [{ salesOrderItemId, quantity: '4.000', gstRatePct: '18.0000' }],
      }),
      apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
        salesOrderId,
        invoiceType: 'DOMESTIC_GST',
        invoiceDate: '2026-02-02',
        lines: [{ salesOrderItemId, quantity: '4.000', gstRatePct: '18.0000' }],
      }),
    ]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    // 3. Send inv1 and verify DB trigger blocks direct commercial update
    const inv1Id = inv1.json.data.header.id as string;
    const sentRes = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/sales-invoices/${inv1Id}/send`,
    );
    assert.equal(sentRes.status, 200);
    assert.equal(sentRes.json.data.header.status, 'SENT');

    await assert.rejects(
      () =>
        ctx!.db.execute(
          sql`UPDATE sales_invoices SET grand_total = '9999.0000' WHERE id = ${inv1Id}`,
        ),
      (err: unknown) => {
        const msg = `${(err as Error)?.message ?? ''} ${((err as { cause?: Error })?.cause?.message) ?? ''}`;
        return /Finalized sales invoice commercial values cannot be modified/i.test(msg);
      },
    );

    // 4. Verify PDF download
    const pdfRes = await fetch(`${ctx!.baseUrl}/api/v1/finance/sales-invoices/${inv1Id}/pdf`, {
      headers: { Authorization: `Bearer ${financeSess.accessToken}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');

    // 5. Partial & full customer payment + overpayment rejection
    const pay1 = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-payments', {
      partyId: customerId,
      paymentDate: '2026-02-05',
      totalAmount: '3000.0000',
      paymentMethod: 'RTGS',
      referenceNumber: 'UTR-CUST-001',
      allocations: [{ invoiceId: inv1Id, allocatedAmount: '3000.0000' }],
    });
    assert.equal(pay1.status, 201);

    const overPay = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-payments', {
      partyId: customerId,
      paymentDate: '2026-02-06',
      totalAmount: '5000.0000',
      paymentMethod: 'RTGS',
      referenceNumber: 'UTR-CUST-OVER',
      allocations: [{ invoiceId: inv1Id, allocatedAmount: '5000.0000' }],
    });
    assert.equal(overPay.status, 409);

    const pay2 = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-payments', {
      partyId: customerId,
      paymentDate: '2026-02-07',
      totalAmount: '4080.0000',
      paymentMethod: 'NEFT',
      referenceNumber: 'UTR-CUST-002',
      allocations: [{ invoiceId: inv1Id, allocatedAmount: '4080.0000' }],
    });
    assert.equal(pay2.status, 201);

    const finalInv = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'GET',
      `/api/v1/finance/sales-invoices/${inv1Id}`,
    );
    assert.equal(finalInv.json.data.header.status, 'PAID');
    assert.equal(finalInv.json.data.header.outstandingAmount, '0.0000');
  });

  it('enforces Purchase Invoice GRN accepted-qty cap, duplicate vendor bill block, mismatch variance approval, SoD, and vendor payment', async () => {
    // 1. Reject quantity exceeding acceptedQty (6.0000) — rejected/quarantined qty cannot be invoiced
    const overGrn = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/purchase-invoices', {
      vendorId,
      purchaseOrderId: poId,
      grnId,
      vendorInvoiceNumber: 'BILL-001',
      vendorInvoiceDate: '2026-02-01',
      lines: [
        {
          purchaseOrderLineId: poLineId,
          grnLineId,
          quantity: '8.0000',
          unitRate: '500.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(overGrn.status, 409);

    // 2. Create with rate mismatch (520 vs PO 500) -> MISMATCH_BLOCKED
    const piRes = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/purchase-invoices', {
      vendorId,
      purchaseOrderId: poId,
      grnId,
      vendorInvoiceNumber: 'BILL-001',
      vendorInvoiceDate: '2026-02-01',
      lines: [
        {
          purchaseOrderLineId: poLineId,
          grnLineId,
          quantity: '6.0000',
          unitRate: '520.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(piRes.status, 201);
    assert.equal(piRes.json.data.header.matchStatus, 'MISMATCH_BLOCKED');
    const piId = piRes.json.data.header.id as string;

    // 3. Duplicate vendor bill number rejected (409)
    const dupBill = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/purchase-invoices', {
      vendorId,
      purchaseOrderId: poId,
      grnId,
      vendorInvoiceNumber: 'bill-001',
      vendorInvoiceDate: '2026-02-01',
      lines: [
        {
          purchaseOrderLineId: poLineId,
          grnLineId,
          quantity: '1.0000',
          unitRate: '500.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(dupBill.status, 409);

    // 4. Submit & enforce SoD (financeSess cannot approve own invoice -> 403)
    const subRes = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/purchase-invoices/${piId}/submit`,
    );
    assert.equal(subRes.status, 200);

    const selfApp = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/purchase-invoices/${piId}/approve`,
      { overrideMismatch: true, notes: 'Self approve attempt' },
    );
    assert.equal(selfApp.status, 403);

    // 5. Super Admin cannot approve without variance override, succeeds with overrideMismatch: true
    const noOverride = await apiJson(
      ctx!.baseUrl,
      superAdminSess,
      'POST',
      `/api/v1/finance/purchase-invoices/${piId}/approve`,
      {},
    );
    assert.equal(noOverride.status, 409);

    const okApp = await apiJson(
      ctx!.baseUrl,
      superAdminSess,
      'POST',
      `/api/v1/finance/purchase-invoices/${piId}/approve`,
      { overrideMismatch: true, notes: 'Approved steel surcharge' },
    );
    assert.equal(okApp.status, 200);
    assert.equal(okApp.json.data.header.status, 'APPROVED');
    assert.equal(okApp.json.data.header.matchStatus, 'VARIANCE_APPROVED');

    // 6. Unauthorized RBAC check
    const unauth = await apiJson(
      ctx!.baseUrl,
      noPermSess,
      'GET',
      '/api/v1/finance/purchase-invoices',
    );
    assert.equal(unauth.status, 403);
  });

  it('remediates M22-01 dashboard 6-decimal FX, M22-03 payment reversal & duplicate refs, M22-04/05/06 rules', async () => {
    const [existingGrn] = await ctx!.db
      .select()
      .from(schema.goodsReceiptNotes)
      .where(sql`id = ${grnId}`);
    const [existingGrnLine] = await ctx!.db
      .select()
      .from(schema.goodsReceiptNoteLines)
      .where(sql`id = ${grnLineId}`);
    const [grn2] = await ctx!.db
      .insert(schema.goodsReceiptNotes)
      .values({
        organizationId: orgId,
        grnNumber: 'GRN-2026-000002',
        purchaseOrderId: poId,
        vendorId,
        vendorCodeSnapshot: 'VND-00001',
        vendorNameSnapshot: 'Chaand International',
        status: 'ACCEPTED',
        qcOverallStatus: 'ACCEPTED',
        receivedDate: '2026-02-02',
        receivedByUserId: existingGrn!.receivedByUserId,
      } as never)
      .returning();
    const [grn2Line] = await ctx!.db
      .insert(schema.goodsReceiptNoteLines)
      .values({
        organizationId: orgId,
        grnId: grn2!.id,
        lineNumber: 1,
        purchaseOrderLineId: poLineId,
        itemKind: existingGrnLine!.itemKind,
        itemKey: existingGrnLine!.itemKey,
        itemCodeSnapshot: existingGrnLine!.itemCodeSnapshot,
        itemNameSnapshot: existingGrnLine!.itemNameSnapshot,
        unitCostSnapshot: existingGrnLine!.unitCostSnapshot,
        qcStatus: 'ACCEPTED',
        uom: existingGrnLine!.uom,
        receivedQty: '2.0000',
        acceptedQty: '2.0000',
        rejectedQty: '0.0000',
        quarantinedQty: '0.0000',
      } as never)
      .returning();

    // 1. M22-05: Export USD invoice from INR SO rejects missing exchangeRateToInr (400)
    const missingFx = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
      salesOrderId,
      invoiceType: 'EXPORT_COMMERCIAL',
      exportTaxTreatment: 'LUT_ZERO_RATED',
      invoiceDate: '2026-02-02',
      lines: [{ salesOrderItemId: salesOrderItem2Id, quantity: '1.000', gstRatePct: '18.0000' }],
    });
    assert.equal(missingFx.status, 400);

    // Create Export USD invoice with 6-decimal FX rate (84.512345) and send it
    const usdInv = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-invoices', {
      salesOrderId,
      invoiceType: 'EXPORT_COMMERCIAL',
      exportTaxTreatment: 'LUT_ZERO_RATED',
      currencyCode: 'USD',
      exchangeRateToInr: '84.512345',
      invoiceDate: '2026-02-02',
      lines: [{ salesOrderItemId: salesOrderItem2Id, quantity: '1.000', gstRatePct: '18.0000' }],
    });
    assert.equal(usdInv.status, 201);
    const usdInvId = usdInv.json.data.header.id as string;

    const sendUsd = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/sales-invoices/${usdInvId}/send`,
    );
    assert.equal(sendUsd.status, 200);

    // 2. M22-01: Dashboard must succeed with 200 when open INR/USD 6-decimal FX receivables & payables exist
    const dashRes = await apiJson(ctx!.baseUrl, financeSess, 'GET', '/api/v1/finance/dashboard');
    assert.equal(dashRes.status, 200);
    assert.ok(dashRes.json.data.openReceivableInvoices >= 1);
    assert.ok(dashRes.json.data.openPayableInvoices >= 1);
    assert.ok(Number(dashRes.json.data.totalReceivablesInr) > 0);
    assert.ok(Number(dashRes.json.data.totalPayablesInr) > 0);

    // 3. M22-06: Direct SQL modification of non-DRAFT sales_invoice_lines must be blocked by DB trigger
    await assert.rejects(
      ctx!.pool.query(`UPDATE sales_invoice_lines SET quantity = '99.000' WHERE sales_invoice_id = $1`, [usdInvId]),
      /Sales invoice lines cannot be modified or deleted/,
    );

    // 4. M22-03: Concurrent duplicate customer payment reference -> exactly one 201, one 409
    const payPayload = {
      partyId: customerId,
      paymentDate: '2026-02-03',
      currencyCode: 'USD',
      exchangeRateToInr: '84.512345',
      totalAmount: usdInv.json.data.header.grandTotal,
      paymentMethod: 'WIRE_TRANSFER',
      referenceNumber: 'SWIFT-REF-9988',
      allocations: [
        {
          invoiceId: usdInvId,
          allocatedAmount: usdInv.json.data.header.grandTotal,
        },
      ],
    };
    const [pA, pB] = await Promise.all([
      apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-payments', payPayload),
      apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/sales-payments', payPayload),
    ]);
    assert.deepEqual([pA.status, pB.status].sort(), [201, 409]);
    const payId = (pA.status === 201 ? pA.json.data.id : pB.json.data.id) as string;

    // Verify invoice is now PAID, then reverse payment -> restored to SENT and repeated reversal blocked (409)
    const invPaid = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'GET',
      `/api/v1/finance/sales-invoices/${usdInvId}`,
    );
    assert.equal(invPaid.json.data.header.status, 'PAID');

    const revRes = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/sales-payments/${payId}/reverse`,
      { reason: 'Bank wire bounced' },
    );
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.data.status, 'REVERSED');

    const invRestored = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'GET',
      `/api/v1/finance/sales-invoices/${usdInvId}`,
    );
    assert.equal(invRestored.json.data.header.status, 'SENT');
    assert.equal(invRestored.json.data.header.paidAmount, '0.0000');

    const dupRev = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'POST',
      `/api/v1/finance/sales-payments/${payId}/reverse`,
      { reason: 'Second reversal attempt' },
    );
    assert.equal(dupRev.status, 409);

    // 5. M22-04: Draft purchase invoice update (PATCH) using grn2
    const draftPi = await apiJson(ctx!.baseUrl, financeSess, 'POST', '/api/v1/finance/purchase-invoices', {
      vendorId,
      purchaseOrderId: poId,
      grnId: grn2!.id,
      vendorInvoiceNumber: 'BILL-EDIT-01',
      vendorInvoiceDate: '2026-02-04',
      lines: [
        {
          purchaseOrderLineId: poLineId,
          grnLineId: grn2Line!.id,
          quantity: '1.0000',
          unitRate: '500.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(draftPi.status, 201);
    const draftPiId = draftPi.json.data.header.id as string;

    const patchPi = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'PATCH',
      `/api/v1/finance/purchase-invoices/${draftPiId}`,
      {
        vendorInvoiceNumber: 'BILL-EDIT-01-REV',
        notes: 'Updated draft bill',
      },
    );
    assert.equal(patchPi.status, 200);
    assert.equal(patchPi.json.data.header.vendorInvoiceNumber, 'BILL-EDIT-01-REV');

    // Eligible lines lookup endpoints work cleanly
    const eligSo = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'GET',
      `/api/v1/finance/sales-orders/${salesOrderId}/eligible-lines`,
    );
    assert.equal(eligSo.status, 200);
    assert.ok(Array.isArray(eligSo.json.data.items));

    const eligPo = await apiJson(
      ctx!.baseUrl,
      financeSess,
      'GET',
      `/api/v1/finance/purchase-orders/${poId}/eligible-lines`,
    );
    assert.equal(eligPo.status, 200);
    assert.ok(Array.isArray(eligPo.json.data.lines));
  });
});
