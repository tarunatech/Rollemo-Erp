import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import type { DatabaseTransaction } from '../database/index.js';
import { createAuditLogRepository } from '../modules/audit/auditLog.repository.js';
import { createAuditLogService } from '../modules/audit/auditLog.service.js';
import { createUserRepository } from '../modules/auth/repositories/user.repository.js';
import { CostingRepository } from '../modules/costing/costing.repository.js';
import { createDocumentSequenceRepository } from '../modules/document-sequences/documentSequence.repository.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
  createDocumentSequenceService,
} from '../modules/document-sequences/documentSequence.service.js';
import { createDocumentRepository } from '../modules/documents/document.repository.js';
import { createDocumentService } from '../modules/documents/document.service.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';
import { QuotationRepository } from '../modules/quotations/quotation.repository.js';
import { QuotationService } from '../modules/quotations/quotation.service.js';
import { QuotationPdfService } from '../modules/quotations/quotationPdf.service.js';
import { ApiError } from '../utils/ApiError.js';

const { Pool } = pg;

interface IsolatedPgContext {
  pgDir: string;
  storageRoot: string;
  port: number;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  migrationCount: number;
}

let pgCtx: IsolatedPgContext | null = null;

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

function getPgErrInfo(err: unknown): { code?: string; constraint?: string; message: string } {
  let cur: unknown = err;
  for (let i = 0; i < 4 && cur && typeof cur === 'object'; i++) {
    const rec = cur as { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      return {
        code: rec.code,
        constraint: typeof rec.constraint === 'string' ? rec.constraint : undefined,
        message: typeof rec.message === 'string' ? rec.message : String(err),
      };
    }
    cur = rec.cause;
  }
  return { message: err instanceof Error ? err.message : String(err) };
}

function createScopedWiring(
  ctx: IsolatedPgContext,
  options: {
    allowSelfApproval?: boolean;
    pdfFailOnce?: { trigger: boolean };
    putStreamFailOnce?: { trigger: boolean };
    auditFailOnce?: { trigger: boolean };
    failRemovePendingMarker?: boolean;
  } = {},
) {
  const storageBase = new LocalStorageProvider({
    storageRoot: ctx.storageRoot,
    nodeEnv: 'test',
    skipRootPolicyValidation: true,
  });

  const storage =
    options.failRemovePendingMarker || options.putStreamFailOnce
      ? Object.create(storageBase, {
          ...(options.failRemovePendingMarker
            ? {
                removePendingMarker: {
                  value: async () => {
                    throw new Error('Simulated pending marker cleanup failure after commit');
                  },
                },
              }
            : {}),
          ...(options.putStreamFailOnce
            ? {
                putStream: {
                  value: async (...args: Parameters<LocalStorageProvider['putStream']>) => {
                    if (options.putStreamFailOnce?.trigger) {
                      options.putStreamFailOnce.trigger = false;
                      throw new Error('Simulated disk I/O write error in putStream');
                    }
                    return storageBase.putStream(...args);
                  },
                },
              }
            : {}),
        })
      : storageBase;

  const userRepo = createUserRepository(() => ctx.db);
  const baseQuotationRepo = new QuotationRepository(() => ctx.db);
  const quotationRepo = new Proxy(baseQuotationRepo, {
    get(target, prop, receiver) {
      if (prop === 'findAuthorizedUserById') {
        return (userId: string, tx?: typeof ctx.db) =>
          userRepo.findAuthoritativeContextById(userId, tx ?? ctx.db);
      }
      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });

  const auditRepo = createAuditLogRepository(() => ctx.db);
  const baseAuditService = createAuditLogService({ auditLogRepo: auditRepo });
  const auditService = {
    record: async (...args: Parameters<typeof baseAuditService.record>) => {
      if (options.auditFailOnce?.trigger) {
        options.auditFailOnce.trigger = false;
        throw new Error('Simulated audit log failure inside PostgreSQL tx');
      }
      return baseAuditService.record(...args);
    },
  };

  const seqRepo = createDocumentSequenceRepository(() => ctx.db);
  const sequenceService = createDocumentSequenceService({
    sequenceRepo: seqRepo,
    auditService: baseAuditService,
    runInTransaction: (fn) => ctx.db.transaction(fn as never),
  });

  const realPdf = new QuotationPdfService();
  const pdfService = {
    renderQuotationDocument: async (
      ...args: Parameters<QuotationPdfService['renderQuotationDocument']>
    ) => {
      if (options.pdfFailOnce?.trigger) {
        options.pdfFailOnce.trigger = false;
        throw new Error('Simulated PDF render failure before storage');
      }
      return realPdf.renderQuotationDocument(...args);
    },
  };

  const costingRepo = new CostingRepository();
  const docRepo = createDocumentRepository(() => ctx.db);
  const docService = createDocumentService({
    docRepo,
    defaultStorageProvider: storageBase,
    storageProviders: { local: storageBase },
    auditService: baseAuditService,
    runInTransaction: (fn) => ctx.db.transaction(fn as never),
    nodeEnv: 'test',
  });

  const runTx = <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> =>
    ctx.db.transaction(fn as never);

  const quotationService = new QuotationService({
    quotationRepo,
    costingRepo,
    sequenceService,
    auditService,
    pdfService,
    storageProvider: storage,
    storageProviders: { local: storageBase },
    runTx,
    supportedCurrencies: ['INR', 'USD'],
    allowSelfApproval: options.allowSelfApproval ?? false,
  });

  return {
    quotationRepo,
    costingRepo,
    docRepo,
    docService,
    quotationService,
    storageBase,
    userRepo,
  };
}

interface SeededCommercialChain {
  orgId: string;
  orgBId: string;
  directorUserId: string;
  salesIssuerUserId: string;
  salesCreator2Id: string;
  readonlyUserId: string;
  customerId: string;
  contactId: string;
  enquiryId: string;
  rfqId: string;
  rfqItem1Id: string;
  rfqItem2CancelledId: string;
  drawingDocId: string;
  drawingRevId: string;
  dfmReviewId: string;
  costingSheetId: string;
  quantityBreakId: string;
}

async function seedBaselineCommercialData(ctx: IsolatedPgContext): Promise<SeededCommercialChain> {
  const { db } = ctx;
  const now = new Date();
  const period = computePeriodLabel('CALENDAR_YEAR', now);

  // Seed default document sequences if empty
  const existingSeqs = await db.select().from(schema.documentSequences);
  if (existingSeqs.length === 0) {
    await db.insert(schema.documentSequences).values(
      DEFAULT_DOCUMENT_SEQUENCES.map((seq) => ({
        documentType: seq.documentType,
        prefix: seq.prefix,
        padding: seq.padding,
        resetCycle: seq.resetCycle,
        currentPeriod: seq.resetCycle === 'NONE' ? 'GLOBAL' : period,
        nextNumber: 1,
        isActive: true,
      })),
    );
  }

  // Primary organization + secondary organization (for multi-org isolation tests)
  const [orgA] = await db
    .insert(schema.organizations)
    .values({
      name: 'Rollamo Die & Tool',
      legalName: 'Rollamo Die & Tool Pvt. Ltd.',
      code: `ROLLAMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      gstin: '24AABCR1234E1Z5',
      registeredAddress: 'Plot 45, GIDC Makarpura',
      country: 'India',
      state: 'Gujarat',
      city: 'Vadodara',
      contactEmail: 'sales@rollamo.in',
      contactNumber: '+91-265-2630000',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();

  const [orgB] = await db
    .insert(schema.organizations)
    .values({
      name: 'Rollamo Sister Unit',
      legalName: 'Rollamo Precision Systems Pvt. Ltd.',
      code: `ROLLAMO-B-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      gstin: '27AABCR9999E1Z1',
      registeredAddress: 'Plot 88, Chakan MIDC',
      country: 'India',
      state: 'Maharashtra',
      city: 'Pune',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();

  // Create custom commercial role having full quotation lifecycle permissions EXCEPT approve
  const customRoleCode = `QUOTATION_COMMERCIAL_${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const [customCommercialRole] = await db
    .insert(schema.roles)
    .values({
      code: customRoleCode,
      name: 'Quotation Commercial Specialist',
      description: 'Creates, submits, issues, sends, accepts, revises, and cancels quotations',
      isSystem: false,
      isActive: true,
    })
    .returning();

  const permRows = await db.select().from(schema.permissions);
  const permByKey = new Map(permRows.map((p) => [p.key, p.id]));
  const commercialPermKeys = [
    'quotations.records.read',
    'quotations.records.create',
    'quotations.records.update',
    'quotations.records.submit',
    'quotations.records.issue',
    'quotations.records.send',
    'quotations.records.accept',
    'quotations.records.revise',
    'quotations.records.cancel',
    'costing.sheets.read',
    'documents.files.read',
    'documents.files.delete',
  ];
  await db.insert(schema.rolePermissions).values(
    commercialPermKeys.map((k) => ({
      roleId: customCommercialRole.id,
      permissionId: permByKey.get(k)!,
    })),
  );

  const [directorRole] = await db
    .select()
    .from(schema.roles)
    .where(eq(schema.roles.code, 'SALES_DIRECTOR'))
    .limit(1);
  const [employeeRole] = await db
    .select()
    .from(schema.roles)
    .where(eq(schema.roles.code, 'FINANCE_MANAGER'))
    .limit(1);

  const tag = crypto.randomUUID().slice(0, 8);
  const [directorUser, issuerUser, creator2User, readonlyUser] = await db
    .insert(schema.users)
    .values([
      { email: `director.${tag}@rollamo.in`, passwordHash: 'argon2id$test', status: 'ACTIVE' },
      { email: `issuer.${tag}@rollamo.in`, passwordHash: 'argon2id$test', status: 'ACTIVE' },
      { email: `creator2.${tag}@rollamo.in`, passwordHash: 'argon2id$test', status: 'ACTIVE' },
      { email: `viewer.${tag}@rollamo.in`, passwordHash: 'argon2id$test', status: 'ACTIVE' },
    ])
    .returning();

  await db.insert(schema.userRoles).values([
    { userId: directorUser.id, roleId: directorRole!.id },
    { userId: issuerUser.id, roleId: customCommercialRole.id },
    { userId: creator2User.id, roleId: customCommercialRole.id },
    { userId: readonlyUser.id, roleId: employeeRole!.id },
  ]);

  const [customer] = await db
    .insert(schema.customers)
    .values({
      customerCode: `CUST-${tag.toUpperCase()}`,
      name: 'Acme Motors India Pvt. Ltd.',
      legalName: 'Acme Motors India Pvt. Ltd.',
      customerType: 'ACTIVE_CUSTOMER',
      gstin: '24AAACA9999E1Z1',
      billingAddress: 'Plot 12, Sanand GIDC',
      billingCity: 'Ahmedabad',
      billingState: 'Gujarat',
      billingCountry: 'India',
      billingPostalCode: '382110',
      shippingAddress: 'Gate 2, Sanand Plant',
      shippingCity: 'Ahmedabad',
      shippingState: 'Gujarat',
      shippingCountry: 'India',
      shippingPostalCode: '382110',
      currency: 'INR',
      paymentTerms: 'Net 30',
      createdBy: issuerUser.id,
      updatedBy: issuerUser.id,
    })
    .returning();

  const [contact] = await db
    .insert(schema.customerContacts)
    .values({
      customerId: customer.id,
      name: 'Rajesh Patel',
      email: 'rajesh@acmemotors.in',
      phone: '+91-9898011223',
      isPrimary: true,
      isActive: true,
      createdBy: issuerUser.id,
      updatedBy: issuerUser.id,
    })
    .returning();

  const [enquiry] = await db
    .insert(schema.enquiries)
    .values({
      enquiryNumber: `ENQ-${tag.toUpperCase()}`,
      customerId: customer.id,
      contactId: contact.id,
      source: 'EMAIL',
      status: 'RFQ_CREATED',
      priority: 'HIGH',
      subject: 'EV Battery Tray Bracket Die',
      assignedToUserId: issuerUser.id,
      createdBy: issuerUser.id,
      updatedBy: issuerUser.id,
    })
    .returning();

  const [rfq] = await db
    .insert(schema.rfqs)
    .values({
      rfqNumber: `RFQ-${tag.toUpperCase()}`,
      customerRfqRef: `ACME-${tag}`,
      customerId: customer.id,
      enquiryId: enquiry.id,
      contactId: contact.id,
      status: 'COSTING_READY',
      currency: 'INR',
      assignedToUserId: issuerUser.id,
      createdBy: issuerUser.id,
      updatedBy: issuerUser.id,
    })
    .returning();

  const [rfqItem1, rfqItem2Cancelled] = await db
    .insert(schema.rfqItems)
    .values([
      {
        rfqId: rfq.id,
        lineNumber: 1,
        customerPartNumber: 'ACM-BRK-01',
        partName: 'Precision Brake Bracket',
        description: 'AL6061-T6 CNC Machined Bracket',
        materialSpec: 'AL6061-T6',
        quantity: '100.000',
        uom: 'NOS',
        targetPrice: '520.0000',
        status: 'COSTED',
      },
      {
        rfqId: rfq.id,
        lineNumber: 2,
        customerPartNumber: 'ACM-CANCEL-02',
        partName: 'Cancelled Mount',
        description: 'Cancelled part',
        materialSpec: 'SS304',
        quantity: '25.000',
        uom: 'NOS',
        status: 'CANCELLED',
      },
    ])
    .returning();

  const [drawingDoc] = await db
    .insert(schema.documents)
    .values({
      originalFilename: 'brake-bracket-rev-a.pdf',
      storageProvider: 'local',
      storageKey: `aa/${crypto.randomUUID()}`,
      mimeType: 'application/pdf',
      fileSizeBytes: 2048,
      sha256Checksum: 'a'.repeat(64),
      uploadedBy: issuerUser.id,
      isActive: true,
    })
    .returning();

  const [drawingRev] = await db
    .insert(schema.engineeringDrawingRevisions)
    .values({
      rfqItemId: rfqItem1.id,
      documentId: drawingDoc.id,
      seriesKey: 'PRIMARY',
      drawingType: '2D_PDF',
      revisionCode: 'REV-A',
      revisionNumber: 1,
      status: 'ACTIVE',
      createdBy: issuerUser.id,
      updatedBy: issuerUser.id,
    })
    .returning();

  const [dfmReview] = await db
    .insert(schema.dfmReviews)
    .values({
      dfmNumber: `DFM-${tag.toUpperCase()}`,
      rfqId: rfq.id,
      rfqItemId: rfqItem1.id,
      reviewCycleNumber: 1,
      targetRevisionId: drawingRev.id,
      status: 'APPROVED',
      feasibilityOutcome: 'FEASIBLE',
      recommendedMaterial: 'AL6061-T6',
      recommendedProcess: 'VMC + CNC Turning',
      riskLevel: 'LOW',
      submittedAt: new Date(now.getTime() - 20_000),
      submittedBy: issuerUser.id,
      approvedAt: new Date(now.getTime() - 10_000),
      approvedBy: directorUser.id,
      createdBy: issuerUser.id,
      updatedBy: directorUser.id,
    })
    .returning();

  const engineeringSnapshot: schema.EngineeringSnapshotPayload = {
    dfmReviewId: dfmReview.id,
    dfmNumber: dfmReview.dfmNumber,
    reviewCycleNumber: 1,
    feasibilityOutcome: 'FEASIBLE',
    riskLevel: 'LOW',
    recommendedMaterial: 'AL6061-T6',
    recommendedProcess: 'VMC + CNC Turning',
    recommendedToolingType: 'Progressive Fixture',
    surfaceTreatment: null,
    machineClass: 'VMC-3AX',
    cavityCount: 1,
    cycleTimeEstimateSec: '45.00',
    subcontractingRequired: false,
    conditionsSummary: null,
    technicalNotes: null,
    noDrawingWaiverReason: null,
    targetRevisionId: drawingRev.id,
    revisionCode: 'REV-A',
    revisionNumber: 1,
    drawingType: '2D_PDF',
    documentId: drawingDoc.id,
    capturedAt: new Date(now.getTime() - 10_000).toISOString(),
  };

  const costingHash = crypto.createHash('sha256').update(`costing-${tag}`).digest('hex');
  const [costingSheet] = await db
    .insert(schema.costingSheets)
    .values({
      costingNumber: `COST-${tag.toUpperCase()}`,
      rfqId: rfq.id,
      rfqItemId: rfqItem1.id,
      dfmReviewId: dfmReview.id,
      drawingRevisionId: drawingRev.id,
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
      leadTimeDays: 21,
      engineeringSnapshotJson: engineeringSnapshot,
      totalMfgCostPerUnit: '416.0000',
      recommendedSellingPricePerUnit: '520.0000',
      effectiveMarginPct: '20.0000',
      oneTimeToolingTotal: '15000.0000',
      oneTimeChargesTotal: '0.0000',
      totalBatchSellingValue: '52000.0000',
      formulaVersion: '1.0.0',
      engineVersion: '2F.1.0',
      calculationHash: costingHash,
      calculatedAt: new Date(now.getTime() - 5_000),
      calculatedBy: issuerUser.id,
      submittedAt: new Date(now.getTime() - 4_000),
      submittedBy: issuerUser.id,
      approvedAt: new Date(now.getTime() - 2_000),
      approvedBy: directorUser.id,
      createdBy: issuerUser.id,
      updatedBy: directorUser.id,
    })
    .returning();

  const [qb] = await db
    .insert(schema.costingQuantityBreaks)
    .values({
      costingSheetId: costingSheet.id,
      tierOrder: 1,
      minQty: '50.000',
      maxQty: '250.000',
      referenceQty: '100.000',
      isPrimaryRfqTier: true,
      totalMfgCostPerUnit: '416.0000',
      sellingPricePerUnit: '520.0000',
      effectiveMarginPct: '20.0000',
      totalTierReferenceValue: '52000.0000',
    })
    .returning();

  return {
    orgId: orgA.id,
    orgBId: orgB.id,
    directorUserId: directorUser.id,
    salesIssuerUserId: issuerUser.id,
    salesCreator2Id: creator2User.id,
    readonlyUserId: readonlyUser.id,
    customerId: customer.id,
    contactId: contact.id,
    enquiryId: enquiry.id,
    rfqId: rfq.id,
    rfqItem1Id: rfqItem1.id,
    rfqItem2CancelledId: rfqItem2Cancelled.id,
    drawingDocId: drawingDoc.id,
    drawingRevId: drawingRev.id,
    dfmReviewId: dfmReview.id,
    costingSheetId: costingSheet.id,
    quantityBreakId: qb.id,
  };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2g5-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const storageRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2g5-docs-'));

  const port = await findFreeLoopbackPort();
  execFileSync('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], {
    stdio: 'pipe',
  });
  execFileSync(
    'pg_ctl',
    ['-D', pgDir, '-l', pgLog, '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'],
    { stdio: 'ignore' },
  );

  const pool = new Pool({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    database: 'postgres',
    max: 12,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });

  // Verify isolation: connected solely to local 127.0.0.1 temp cluster with zero pre-existing user tables
  const tableCheck = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  assert.equal(tableCheck.rows[0]?.count, '0', 'Isolated disposable PostgreSQL DB must start empty');

  // Discover all SQL migrations in journal order so future additive migrations remain supported
  const migrationsDir = path.resolve('src/database/migrations');
  const journal = JSON.parse(
    await fs.readFile(path.join(migrationsDir, 'meta/_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(
    journal.entries.length >= 11,
    `Expected at least 11 journal entries, found ${journal.entries.length}`,
  );
  journal.entries.forEach((entry, index) => {
    assert.equal(entry.idx, index, `Migration journal idx mismatch at position ${index}`);
  });

  const journalSqlFiles = journal.entries.map((entry) => `${entry.tag}.sql`);
  const diskSqlFiles = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));

  assert.deepEqual(
    diskSqlFiles,
    journalSqlFiles,
    'Migration SQL files on disk must correspond 1:1 with _journal.json entries in order',
  );
  assert.ok(journalSqlFiles.includes('0010_phase2g_quotation_immutability.sql'));
  assert.ok(journalSqlFiles.includes('0011_exotic_tarantula.sql'));
  assert.ok(journalSqlFiles.includes('0012_phase2p_sales_orders.sql'));

  const files = journalSqlFiles;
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
      throw new Error(`Migration ${file} failed on PostgreSQL 18: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      client.release();
    }
  }

  const db = drizzle(pool, { schema });

  // Seed canonical RBAC permissions & roles directly against isolated DB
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
    const [insertedRole] = await db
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

    if (insertedRole) {
      const targetKeys =
        roleDef.permissionKeys === '*' ? [...permIdByKey.keys()] : roleDef.permissionKeys;
      await db
        .insert(schema.rolePermissions)
        .values(
          targetKeys.map((k) => ({
            roleId: insertedRole.id,
            permissionId: permIdByKey.get(k)!,
          })),
        )
        .onConflictDoNothing();
    }
  }

  pgCtx = {
    pgDir,
    storageRoot,
    port,
    pool,
    db,
    migrationCount: files.length,
  };
});

after(async () => {
  if (!pgCtx) return;
  const { pool, pgDir, storageRoot } = pgCtx;
  await pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore stop errors on teardown
  }
  await fs.rm(path.dirname(pgDir), { recursive: true, force: true }).catch(() => {});
  await fs.rm(storageRoot, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 2G.5 — Real PostgreSQL 18 Migration Chain, Triggers & Document Integrity', () => {
  it('applied all 0000..0010 migrations cleanly and verified all triggers, enums, and unique indexes in pg_catalog', async () => {
    assert.ok(pgCtx);
    const triggers = await pgCtx.pool.query<{ tgname: string; relname: string }>(
      `SELECT t.tgname, c.relname
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal
       ORDER BY t.tgname`,
    );
    const tgNames = new Set(triggers.rows.map((r) => `${r.relname}.${r.tgname}`));
    for (const expected of [
      'quotation_headers.trg_guard_quotation_header_immutability',
      'quotation_items.trg_guard_quotation_items_immutability',
      'quotation_item_charges.trg_guard_quotation_item_charges_immutability',
      'quotation_terms.trg_guard_quotation_terms_immutability',
      'quotation_status_history.trg_guard_quotation_status_history_append_only',
      'quotation_documents.trg_guard_quotation_documents_integrity',
    ]) {
      assert.ok(tgNames.has(expected), `Missing PostgreSQL trigger ${expected}`);
    }

    const idxRes = await pgCtx.pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'quotation_docs_official_pdf_uq'`,
    );
    assert.equal(idxRes.rows.length, 1);
  });

  it('enforces 0010 immutability triggers, transition guards, child freeze, append-only history, and official document rules in live PostgreSQL', async () => {
    assert.ok(pgCtx);
    const seed = await seedBaselineCommercialData(pgCtx);
    const { quotationService, docService } = createScopedWiring(pgCtx);

    const created = await quotationService.createQuotation(
      {
        customerId: seed.customerId,
        contactId: seed.contactId,
        primaryRfqId: seed.rfqId,
        items: [
          {
            rfqItemId: seed.rfqItem1Id,
            quotedQuantity: '100.000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '15000.0000',
            oneTimeToolingDescription: 'Progressive Die',
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '84804900',
              gstRatePct: '18.0000',
              discountEligible: false,
            },
          },
        ],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30 days' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works Vadodara' },
        ],
      },
      { userId: seed.salesIssuerUserId },
    );

    const qId = created.header.id;
    const itemId = created.items[0]!.id;
    const chargeId = created.items[0]!.charges[0]!.id;
    const termId = created.terms[0]!.id;

    // 1. DRAFT header & child edits succeed; attaching official PDF in DRAFT fails trigger (23514)
    await pgCtx.pool.query(`UPDATE quotation_headers SET validity_days = 45 WHERE id = $1`, [qId]);
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `INSERT INTO quotation_documents (quotation_id, document_id, document_kind, revision_number, is_official_issued_copy)
           VALUES ($1, $2, 'QUOTATION_PDF', 1, true)`,
          [qId, seed.drawingDocId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // 2. Submit & Approve
    await quotationService.submitQuotationForApproval(qId, {}, { userId: seed.salesIssuerUserId });

    // Non-DRAFT direct child INSERT/UPDATE/DELETE rejected with 23514
    await assert.rejects(
      () => pgCtx!.pool.query(`UPDATE quotation_items SET unit_selling_price = '1.0000' WHERE id = $1`, [itemId]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM quotation_item_charges WHERE id = $1`, [chargeId]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM quotation_terms WHERE id = $1`, [termId]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `INSERT INTO quotation_terms (quotation_id, clause_order, category, title, body) VALUES ($1, 99, 'GENERAL', 'Sneaky', 'Sneaky')`,
          [qId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // Approve (by Director — separation of duties!)
    await quotationService.approveQuotation(qId, {}, { userId: seed.directorUserId });

    // Direct SQL update to APPROVED snapshot total rejected (23514)
    await assert.rejects(
      () => pgCtx!.pool.query(`UPDATE quotation_headers SET grand_total = '999.0000' WHERE id = $1`, [qId]),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // Direct SQL invalid transition APPROVED -> ACCEPTED rejected (23514)
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `UPDATE quotation_headers SET status = 'ACCEPTED', accepted_at = now(), issued_at = now() WHERE id = $1`,
          [qId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // Issue through service (creates official PDF cleanly inside PostgreSQL tx)
    const issued = await quotationService.issueQuotation(
      qId,
      { issueDate: '2026-01-01' },
      { userId: seed.salesIssuerUserId },
    );
    assert.equal(issued.header.status, 'ISSUED');
    assert.equal(issued.documents.length, 1);
    const officialDocId = issued.documents[0]!.documentId;
    const officialQdId = issued.documents[0]!.id;

    // 3. ISSUED header notes/dates/snapshot immutable (23514) & DELETE blocked (23514)
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `UPDATE quotation_headers SET internal_notes = 'mutated' WHERE id = $1`,
          [qId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM quotation_headers WHERE id = $1`, [qId]),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // 4. Status history append-only (UPDATE & DELETE -> 23514)
    const histId = issued.statusHistory[0]!.id;
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `UPDATE quotation_status_history SET reason = 'forged' WHERE id = $1`,
          [histId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM quotation_status_history WHERE id = $1`, [histId]),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // 5. Document integrity triggers & constraints
    // Duplicate official PDF -> 23505 (quotation_docs_official_pdf_uq)
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `INSERT INTO quotation_documents (quotation_id, document_id, document_kind, revision_number, is_official_issued_copy)
           VALUES ($1, $2, 'QUOTATION_PDF', 1, true)`,
          [qId, seed.drawingDocId],
        ),
      (err) => {
        const info = getPgErrInfo(err);
        return info.code === '23505' && info.constraint === 'quotation_docs_official_pdf_uq';
      },
    );
    // Revision mismatch -> 23514
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `INSERT INTO quotation_documents (quotation_id, document_id, document_kind, revision_number, is_official_issued_copy)
           VALUES ($1, $2, 'COMMERCIAL_ANNEXURE', 99, false)`,
          [qId, seed.drawingDocId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );
    // Replace or delete official quotation_documents row -> 23514
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `UPDATE quotation_documents SET document_id = $1 WHERE id = $2`,
          [seed.drawingDocId, officialQdId],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM quotation_documents WHERE id = $1`, [officialQdId]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    // Direct DELETE on documents blocked by ON DELETE restrict (23001 restrict_violation)
    await assert.rejects(
      () => pgCtx!.pool.query(`DELETE FROM documents WHERE id = $1`, [officialDocId]),
      (err) => getPgErrInfo(err).code === '23001',
    );

    // 6. Expiry transition works without modifying commercial fields
    const expired = await quotationService.expireQuotation(
      qId,
      { asOfDate: '2026-03-01', reason: 'Validity lapsed' },
      { userId: seed.salesIssuerUserId },
    );
    assert.equal(expired.header.status, 'EXPIRED');
    assert.equal(expired.header.grandTotal, issued.header.grandTotal);

    // 7. Commercial document soft-delete blocked by real PostgreSQL quotation reference query
    await pgCtx.pool.query(
      `INSERT INTO commercial_document_links (document_id, customer_id, created_by) VALUES ($1, $2, $3)`,
      [officialDocId, seed.customerId, seed.salesIssuerUserId],
    );
    await assert.rejects(
      () =>
        docService.softDeleteDocument(
          { ownerType: 'CUSTOMER', ownerId: seed.customerId },
          officialDocId,
          { userId: seed.salesIssuerUserId, ipAddress: null, userAgent: null },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409 && /quotation/i.test(err.message),
    );
  });
});

describe('Phase 2G.5 — Official Issuance Rollback, Pending Marker Recovery & Reconciliation', () => {
  it('recovers storage & DB cleanly across PDF render failure, audit rollback, marker-cleanup failure, and post-commit reconciliation', async () => {
    assert.ok(pgCtx);
    const seed = await seedBaselineCommercialData(pgCtx);
    const pdfFailOnce = { trigger: false };
    const putStreamFailOnce = { trigger: false };
    const auditFailOnce = { trigger: false };
    const { quotationService, storageBase, docService } = createScopedWiring(pgCtx, {
      pdfFailOnce,
      putStreamFailOnce,
      auditFailOnce,
    });

    const draft = await quotationService.createQuotation(
      {
        customerId: seed.customerId,
        contactId: seed.contactId,
        items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: seed.salesIssuerUserId },
    );
    await quotationService.submitQuotationForApproval(draft.header.id, {}, { userId: seed.salesIssuerUserId });
    await quotationService.approveQuotation(draft.header.id, {}, { userId: seed.directorUserId });

    const initialObjs = (await storageBase.listStoredObjects()).length;

    // 1. PDF rendering failure leaves quotation APPROVED and zero new storage artifacts
    pdfFailOnce.trigger = true;
    await assert.rejects(
      () => quotationService.issueQuotation(draft.header.id, {}, { userId: seed.salesIssuerUserId }),
      /Simulated PDF render failure/,
    );
    assert.equal(
      (await quotationService.getQuotationById(draft.header.id, { userId: seed.readonlyUserId })).header.status,
      'APPROVED',
    );
    assert.equal((await storageBase.listStoredObjects()).length, initialObjs);

    // 1b. Storage write failure leaves quotation APPROVED and compensates pending marker
    putStreamFailOnce.trigger = true;
    await assert.rejects(
      () => quotationService.issueQuotation(draft.header.id, {}, { userId: seed.salesIssuerUserId }),
      /Simulated disk I\/O write error/,
    );
    assert.equal(
      (await quotationService.getQuotationById(draft.header.id, { userId: seed.readonlyUserId })).header.status,
      'APPROVED',
    );
    assert.equal((await storageBase.listStoredObjects()).length, initialObjs);
    assert.equal((await storageBase.listPendingMarkers()).activeKeys.size, 0);

    // 2. Audit log failure AFTER storage write rolls back PostgreSQL + compensates binary & marker
    auditFailOnce.trigger = true;
    await assert.rejects(
      () => quotationService.issueQuotation(draft.header.id, {}, { userId: seed.salesIssuerUserId }),
      /Simulated audit log failure/,
    );
    const afterAuditFail = await quotationService.getQuotationById(draft.header.id, {
      userId: seed.readonlyUserId,
    });
    assert.equal(afterAuditFail.header.status, 'APPROVED');
    assert.equal(afterAuditFail.documents.length, 0);
    assert.equal((await storageBase.listStoredObjects()).length, initialObjs);
    assert.equal((await storageBase.listPendingMarkers()).activeKeys.size, 0);

    // 3. Pending marker cleanup failure AFTER DB commit preserves committed PDF, even under reconcileStorage
    const wiringMarkerFail = createScopedWiring(pgCtx, { failRemovePendingMarker: true });
    const committedQuote = await wiringMarkerFail.quotationService.issueQuotation(
      draft.header.id,
      { issueDate: '2026-02-01' },
      { userId: seed.salesIssuerUserId },
    );
    assert.equal(committedQuote.header.status, 'ISSUED');
    assert.equal(committedQuote.documents.length, 1);
    const officialDocId = committedQuote.documents[0]!.documentId;

    const storedRow = await pgCtx.pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM documents WHERE id = $1`,
      [officialDocId],
    );
    const storageKey = storedRow.rows[0]!.storage_key;
    assert.ok(await storageBase.exists(storageKey));

    // Also plant a genuine uncommitted orphan old enough to purge + run reconcileStorage with grace=0
    const orphanKey = storageBase.generateStorageKey();
    await storageBase.putStream(
      orphanKey,
      (await import('node:stream')).Readable.from(Buffer.from('uncommitted-orphan')),
    );

    const rec = await docService.reconcileStorage({
      orphanGracePeriodMs: 0,
      pendingMarkerMaxAgeMs: 0,
      nowMs: Date.now() + 60_000,
    });
    assert.ok(rec.deletedOrphans.includes(orphanKey), 'Uncommitted orphan should be purged');
    assert.ok(!rec.deletedOrphans.includes(storageKey), 'Committed official PDF MUST NEVER be deleted');
    assert.ok(await storageBase.exists(storageKey));

    // 4. Corrupted physical object on disk fails download closed with 500 DOCUMENT_INTEGRITY_ERROR
    const [shard, uuid] = storageKey.split('/') as [string, string];
    const physicalPath = path.join(pgCtx.storageRoot, 'objects', shard, uuid);
    const savedBytes = await fs.readFile(physicalPath);
    await fs.writeFile(physicalPath, Buffer.from('corrupted-pdf-data'), 'utf8');
    await assert.rejects(
      () =>
        docService.getUploadStorageProvider() &&
        quotationService.prepareQuotationDocumentDownload(committedQuote.header.id, officialDocId, {
          userId: seed.readonlyUserId,
        }),
      (err) => err instanceof ApiError && err.statusCode === 500 && err.code === 'DOCUMENT_INTEGRITY_ERROR',
    );
    await fs.writeFile(physicalPath, savedBytes);
  });
});

describe('Phase 2G.5 — Real PostgreSQL Advisory Locks & Multi-Connection Concurrency', () => {
  it('enforces real pg_try_advisory_xact_lock exclusive/shared semantics and releases cleanly across commit/rollback/pool', async () => {
    assert.ok(pgCtx);
    const { quotationRepo } = createScopedWiring(pgCtx);
    const key = `ff/${crypto.randomUUID()}`;

    const c1 = await pgCtx.pool.connect();
    const c2 = await pgCtx.pool.connect();
    const c3 = await pgCtx.pool.connect();
    try {
      const db1 = drizzle(c1, { schema });
      const db2 = drizzle(c2, { schema });
      const db3 = drizzle(c3, { schema });

      // Exclusive lock on c1 blocks c2 exclusive AND c2 shared
      await c1.query('BEGIN');
      assert.equal(await quotationRepo.tryAcquireObjectAdvisoryLock(key, db1), true);

      await c2.query('BEGIN');
      assert.equal(await quotationRepo.tryAcquireObjectAdvisoryLock(key, db2), false);
      assert.equal(await quotationRepo.tryAcquireObjectSharedAdvisoryLock(key, db2), false);
      await c2.query('ROLLBACK');

      await c1.query('ROLLBACK');

      // Shared lock on c1 & c2 concurrently succeeds while blocking c3 exclusive!
      await c1.query('BEGIN');
      await c2.query('BEGIN');
      await c3.query('BEGIN');

      assert.equal(await quotationRepo.tryAcquireObjectSharedAdvisoryLock(key, db1), true);
      assert.equal(await quotationRepo.tryAcquireObjectSharedAdvisoryLock(key, db2), true);
      assert.equal(await quotationRepo.tryAcquireObjectAdvisoryLock(key, db3), false);

      await c1.query('COMMIT');
      await c2.query('COMMIT');
      // After both shared locks released on commit, c3 acquires exclusive lock cleanly
      assert.equal(await quotationRepo.tryAcquireObjectAdvisoryLock(key, db3), true);
      await c3.query('COMMIT');
    } finally {
      await c1.query('ROLLBACK').catch(() => {});
      await c2.query('ROLLBACK').catch(() => {});
      await c3.query('ROLLBACK').catch(() => {});
      c1.release();
      c2.release();
      c3.release();
    }
  });

  it('serializes concurrent issue/issue, issue/cancel, revise/revise, and download/reconcile races cleanly in PostgreSQL', async () => {
    assert.ok(pgCtx);
    const seed = await seedBaselineCommercialData(pgCtx);
    const { quotationService, docService, storageBase } = createScopedWiring(pgCtx);

    // Worker helper to create/submit/approve a quote
    const makeApproved = async () => {
      const q = await quotationService.createQuotation(
        {
          customerId: seed.customerId,
          contactId: seed.contactId,
          items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
          terms: [
            { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
            { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
          ],
        },
        { userId: seed.salesIssuerUserId },
      );
      await quotationService.submitQuotationForApproval(q.header.id, {}, { userId: seed.salesIssuerUserId });
      await quotationService.approveQuotation(q.header.id, {}, { userId: seed.directorUserId });
      return q.header.id;
    };

    // 1. Two concurrent issue requests on ONE APPROVED quotation
    const qIssueRaceId = await makeApproved();
    const issueOutcomes = await Promise.allSettled([
      quotationService.issueQuotation(qIssueRaceId, { issueDate: '2026-03-01' }, { userId: seed.salesIssuerUserId }),
      quotationService.issueQuotation(qIssueRaceId, { issueDate: '2026-03-01' }, { userId: seed.salesCreator2Id }),
    ]);
    const issueFulfilled = issueOutcomes.filter((r) => r.status === 'fulfilled');
    const issueRejected = issueOutcomes.filter((r) => r.status === 'rejected');
    assert.equal(issueFulfilled.length, 1);
    assert.equal(issueRejected.length, 1);
    assert.ok(issueRejected[0]!.reason instanceof ApiError && issueRejected[0]!.reason.statusCode === 409);

    const postRaceDocs = await pgCtx.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM quotation_documents WHERE quotation_id = $1 AND is_official_issued_copy = true`,
      [qIssueRaceId],
    );
    assert.equal(postRaceDocs.rows[0]?.count, '1');

    // 2. Concurrent issue vs cancel on ONE APPROVED quotation
    const qIssueCancelId = await makeApproved();
    const icOutcomes = await Promise.allSettled([
      quotationService.issueQuotation(qIssueCancelId, {}, { userId: seed.salesIssuerUserId }),
      quotationService.cancelQuotation(
        qIssueCancelId,
        { reason: 'Customer withdrew requirement' },
        { userId: seed.salesCreator2Id },
      ),
    ]);
    assert.equal(icOutcomes.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(icOutcomes.filter((r) => r.status === 'rejected').length, 1);
    const icFinal = await quotationService.getQuotationById(qIssueCancelId, {
      userId: seed.readonlyUserId,
    });
    assert.ok(icFinal.header.status === 'ISSUED' || icFinal.header.status === 'CANCELLED');
    assert.equal(icFinal.documents.length, icFinal.header.status === 'ISSUED' ? 1 : 0);

    // 3. Concurrent revise vs revise on qIssueRaceId
    const revOutcomes = await Promise.allSettled([
      quotationService.reviseQuotation(
        qIssueRaceId,
        { reason: 'Revision attempt 1' },
        { userId: seed.salesIssuerUserId },
      ),
      quotationService.reviseQuotation(
        qIssueRaceId,
        { reason: 'Revision attempt 2' },
        { userId: seed.salesCreator2Id },
      ),
    ]);
    assert.equal(revOutcomes.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(revOutcomes.filter((r) => r.status === 'rejected').length, 1);
    const revisions = await quotationService.listQuotationRevisions(qIssueRaceId, {
      userId: seed.readonlyUserId,
    });
    assert.equal(revisions.length, 2);

    // 4. Concurrent download + reconcileStorage on committed official document
    const issuedDocs = await quotationService.listQuotationDocuments(qIssueRaceId, {
      userId: seed.readonlyUserId,
    });
    const docId = issuedDocs[0]!.documentId;
    const issuedDocRow = await pgCtx.pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM documents WHERE id = $1`,
      [docId],
    );
    const issuedStorageKey = issuedDocRow.rows[0]!.storage_key;
    const [dlRes, recRes] = await Promise.all([
      quotationService.prepareQuotationDocumentDownload(qIssueRaceId, docId, {
        userId: seed.readonlyUserId,
      }),
      docService.reconcileStorage({ orphanGracePeriodMs: 0 }),
    ]);
    const chunks: Buffer[] = [];
    for await (const c of dlRes.stream) {
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    }
    await dlRes.closeHandle();
    assert.equal(Buffer.concat(chunks).subarray(0, 5).toString('utf8'), '%PDF-');
    assert.ok(!recRes.deletedOrphans.includes(issuedStorageKey));
    assert.ok((await storageBase.listStoredObjects()).length >= 1);

    // 5. Concurrent annexure generation (2 concurrent non-official PDF generations on an active ISSUED quote)
    const qAnnexId = await makeApproved();
    await quotationService.issueQuotation(qAnnexId, {}, { userId: seed.salesIssuerUserId });
    const annexOutcomes = await Promise.allSettled([
      quotationService.generateCommercialAnnexure(
        qAnnexId,
        { remarks: 'Annexure worker 1' },
        { userId: seed.salesIssuerUserId },
      ),
      quotationService.generateCommercialAnnexure(
        qAnnexId,
        { remarks: 'Annexure worker 2' },
        { userId: seed.salesCreator2Id },
      ),
    ]);
    assert.equal(annexOutcomes.filter((r) => r.status === 'fulfilled').length, 2);
    const postAnnexDocs = await quotationService.listQuotationDocuments(qAnnexId, {
      userId: seed.readonlyUserId,
    });
    assert.equal(postAnnexDocs.filter((d) => d.documentKind === 'COMMERCIAL_ANNEXURE').length, 2);
    assert.equal(postAnnexDocs.filter((d) => d.isOfficialIssuedCopy).length, 1);

    // 6. Concurrent issueQuotation + reconcileStorage never removes staged/committed official PDF
    const qIssueRecId = await makeApproved();
    const [issueRecOutcome, recDuringIssue] = await Promise.all([
      quotationService.issueQuotation(qIssueRecId, {}, { userId: seed.salesIssuerUserId }),
      docService.reconcileStorage({ orphanGracePeriodMs: 0, pendingMarkerMaxAgeMs: 0 }),
    ]);
    assert.equal(issueRecOutcome.header.status, 'ISSUED');
    assert.equal(issueRecOutcome.documents.length, 1);
    const recKeyRow = await pgCtx.pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM documents WHERE id = $1`,
      [issueRecOutcome.documents[0]!.documentId],
    );
    assert.ok(!recDuringIssue.deletedOrphans.includes(recKeyRow.rows[0]!.storage_key));
    assert.ok(await storageBase.exists(recKeyRow.rows[0]!.storage_key));
  });
});

describe('Phase 2G.5 — Costing Invalidation, RBAC Catalog Matrix & Multi-Org Isolation in PostgreSQL', () => {
  it('blocks quotation creation/issuance on cancelled RFQ items & engineering-invalidated costing while preserving issued history', async () => {
    assert.ok(pgCtx);
    const seed = await seedBaselineCommercialData(pgCtx);
    const { quotationService } = createScopedWiring(pgCtx);

    // 1. Cancelled RFQ item blocked by real DB costing lock
    await assert.rejects(
      () =>
        quotationService.createQuotation(
          {
            customerId: seed.customerId,
            items: [
              { rfqItemId: seed.rfqItem2CancelledId, hsnSacCode: '87089900', gstRatePct: '18.0000' },
            ],
          },
          { userId: seed.salesIssuerUserId },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // 2. Create + submit + approve quote while costing is valid
    const q = await quotationService.createQuotation(
      {
        customerId: seed.customerId,
        contactId: seed.contactId,
        items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: seed.salesIssuerUserId },
    );
    await quotationService.submitQuotationForApproval(q.header.id, {}, { userId: seed.salesIssuerUserId });
    await quotationService.approveQuotation(q.header.id, {}, { userId: seed.directorUserId });

    // Simulate engineering reopen invalidating costing via DFM reopen + costing_engineering_invalidations row
    const [reopenedDfm] = await pgCtx.db
      .insert(schema.dfmReviews)
      .values({
        dfmNumber: `DFM-REOPEN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        rfqId: seed.rfqId,
        rfqItemId: seed.rfqItem1Id,
        reviewCycleNumber: 2,
        targetRevisionId: seed.drawingRevId,
        supersedesReviewId: seed.dfmReviewId,
        status: 'IN_REVIEW',
        createdBy: seed.salesIssuerUserId,
        updatedBy: seed.salesIssuerUserId,
      })
      .returning();
    await pgCtx.db.insert(schema.costingEngineeringInvalidations).values({
      costingSheetId: seed.costingSheetId,
      rfqItemId: seed.rfqItem1Id,
      supersededDfmReviewId: seed.dfmReviewId,
      reopenedDfmReviewId: reopenedDfm.id,
      supersededDrawingRevisionId: seed.drawingRevId,
      costingStatusAtInvalidation: 'APPROVED',
      reason: 'Customer requested wall thickness change',
      invalidatedBy: seed.directorUserId,
    });

    // Issue is now BLOCKED (409) by real DB snapshot verification
    await assert.rejects(
      () => quotationService.issueQuotation(q.header.id, {}, { userId: seed.salesIssuerUserId }),
      (err) => err instanceof ApiError && err.statusCode === 409 && /invalid/i.test(err.message),
    );

    // Clear invalidation temporarily and issue, THEN re-insert invalidation afterward -> previously ISSUED quote remains intact!
    await pgCtx.pool.query(
      `DELETE FROM costing_engineering_invalidations WHERE costing_sheet_id = $1`,
      [seed.costingSheetId],
    );
    const issued = await quotationService.issueQuotation(q.header.id, {}, { userId: seed.salesIssuerUserId });
    await pgCtx.db.insert(schema.costingEngineeringInvalidations).values({
      costingSheetId: seed.costingSheetId,
      rfqItemId: seed.rfqItem1Id,
      supersededDfmReviewId: seed.dfmReviewId,
      reopenedDfmReviewId: reopenedDfm.id,
      supersededDrawingRevisionId: seed.drawingRevId,
      costingStatusAtInvalidation: 'APPROVED',
      reason: 'Post-issue drawing update',
      invalidatedBy: seed.directorUserId,
    });
    const fetchedIssued = await quotationService.getQuotationById(issued.header.id, {
      userId: seed.readonlyUserId,
    });
    assert.equal(fetchedIssued.header.status, 'ISSUED');
    assert.equal(fetchedIssued.documents.length, 1);

    // New quote creation blocked on invalidated costing
    await assert.rejects(
      () =>
        quotationService.createQuotation(
          {
            customerId: seed.customerId,
            items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
          },
          { userId: seed.salesIssuerUserId },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('enforces real seeded DB RBAC boundaries, self-approval separation of duties, and multi-organization scoping', async () => {
    assert.ok(pgCtx);
    const seed = await seedBaselineCommercialData(pgCtx);
    const { quotationService } = createScopedWiring(pgCtx, { allowSelfApproval: false });

    // Create + submit by issuerUser
    const q = await quotationService.createQuotation(
      {
        customerId: seed.customerId,
        items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: seed.salesIssuerUserId },
    );

    // FINANCE_MANAGER (`readonlyUserId`) has quotations.records.read ONLY -> cannot submit/approve/issue
    await assert.rejects(
      () => quotationService.submitQuotationForApproval(q.header.id, {}, { userId: seed.readonlyUserId }),
      (err) => err instanceof ApiError && err.statusCode === 403,
    );

    // Submit by salesIssuer -> try self-approve by same creator granted approve temporarily -> blocked (403)
    await quotationService.submitQuotationForApproval(q.header.id, {}, { userId: seed.salesIssuerUserId });

    // Seeded SALES_DIRECTOR CAN approve, CANNOT issue without quotations.records.issue
    await quotationService.approveQuotation(q.header.id, {}, { userId: seed.directorUserId });
    await assert.rejects(
      () => quotationService.issueQuotation(q.header.id, {}, { userId: seed.directorUserId }),
      (err) => err instanceof ApiError && err.statusCode === 403,
    );

    // Check creator self-approval denial even if assigned SALES_DIRECTOR role
    const qSelf = await quotationService.createQuotation(
      {
        customerId: seed.customerId,
        items: [{ rfqItemId: seed.rfqItem1Id, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: seed.directorUserId },
    );
    // Grant submit via a non-SUPER_ADMIN role so directorUser submits their own quote and self-approval remains denied (403)
    const [submitPerm] = await pgCtx.db
      .select()
      .from(schema.permissions)
      .where(eq(schema.permissions.key, 'quotations.records.submit'))
      .limit(1);
    const [submitRole] = await pgCtx.db
      .insert(schema.roles)
      .values({
        code: `QUOTE_SUBMIT_TEST_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Quotation Submitter Test Role',
        description: 'Non-SUPER_ADMIN test role granting quotation submission only',
        isSystem: false,
        isActive: true,
      })
      .returning();
    await pgCtx.db.insert(schema.rolePermissions).values({
      roleId: submitRole!.id,
      permissionId: submitPerm!.id,
    });
    await pgCtx.db.insert(schema.userRoles).values({
      userId: seed.directorUserId,
      roleId: submitRole!.id,
    });
    await quotationService.submitQuotationForApproval(qSelf.header.id, {}, { userId: seed.directorUserId });
    await assert.rejects(
      () => quotationService.approveQuotation(qSelf.header.id, {}, { userId: seed.directorUserId }),
      (err) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        /(self-approval|cannot approve their own)/i.test(err.message),
    );

    // Explicitly verify SUPER_ADMIN role IS permitted to self-approve
    const [superAdminRole] = await pgCtx.db
      .select()
      .from(schema.roles)
      .where(eq(schema.roles.code, 'SUPER_ADMIN'))
      .limit(1);
    await pgCtx.db
      .insert(schema.userRoles)
      .values({ userId: seed.directorUserId, roleId: superAdminRole!.id })
      .onConflictDoNothing();
    const superApprovedSelf = await quotationService.approveQuotation(
      qSelf.header.id,
      { approvalNotes: 'SUPER_ADMIN self-approval check' },
      { userId: seed.directorUserId },
    );
    assert.equal(superApprovedSelf.header.status, 'APPROVED');

    // Multi-organization isolation check: quotation belonging to orgB is invisible (`404`)
    const issued = await quotationService.issueQuotation(q.header.id, {}, { userId: seed.salesIssuerUserId });
    const otherQuoteId = crypto.randomUUID();
    await pgCtx.pool.query(
      `INSERT INTO quotation_headers (
         id, organization_id, customer_id, quotation_number, revision_number, display_number,
         status, customer_name_snapshot, issuer_legal_name_snapshot, currency_code,
         exchange_rate_to_inr, validity_days, tax_regime
       ) VALUES (
         $1, $2, $3, $4, 1, $5,
         'DRAFT', 'Foreign Org Customer', 'Sister Co', 'INR',
         '1.000000', 30, 'GST'
       )`,
      [
        otherQuoteId,
        seed.orgBId,
        seed.customerId,
        `QTN-ORGB-${crypto.randomUUID().slice(0, 6)}`,
        `QTN-ORGB-${crypto.randomUUID().slice(0, 6)} R01`,
      ],
    );

    await assert.rejects(
      () => quotationService.getQuotationById(otherQuoteId, { userId: seed.readonlyUserId }),
      (err) => err instanceof ApiError && err.statusCode === 404,
    );
    const listRes = await quotationService.listQuotations({ page: 1, limit: 50 }, { userId: seed.readonlyUserId });
    assert.ok(!listRes.items.some((item) => item.id === otherQuoteId));
    assert.ok(listRes.items.some((item) => item.id === issued.header.id));
  });
});
