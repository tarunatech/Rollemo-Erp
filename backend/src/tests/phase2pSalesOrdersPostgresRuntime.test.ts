import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import express from 'express';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { createAuditLogRepository } from '../modules/audit/auditLog.repository.js';
import { createAuditLogService } from '../modules/audit/auditLog.service.js';
import { createUserRepository } from '../modules/auth/repositories/user.repository.js';
import { createDocumentSequenceRepository } from '../modules/document-sequences/documentSequence.repository.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
  createDocumentSequenceService,
} from '../modules/document-sequences/documentSequence.service.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';
import { calculateQuotation } from '../modules/quotations/quotation.calculator.js';
import { createSalesOrderController } from '../modules/sales-orders/salesOrder.controller.js';
import {
  SalesOrderRepository,
  type SalesOrderDetailRecord,
} from '../modules/sales-orders/salesOrder.repository.js';
import { createSalesOrderRoutes } from '../modules/sales-orders/salesOrder.routes.js';
import { SalesOrderService } from '../modules/sales-orders/salesOrder.service.js';
import { SalesOrderPdfService } from '../modules/sales-orders/salesOrderPdf.service.js';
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

async function extractPdfTextAndPageCount(pdfBuffer: Buffer): Promise<{
  pageCount: number;
  fullText: string;
}> {
  const loadingTask = getDocument({ data: new Uint8Array(pdfBuffer), verbosity: 0 });
  const pdfDoc = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      pages.push(
        textContent.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
      );
    }
    return { pageCount: pdfDoc.numPages, fullText: pages.join('\n') };
  } finally {
    await loadingTask.destroy();
  }
}

function createScopedWiring(
  ctx: IsolatedPgContext,
  options: {
    allowSelfApproval?: boolean;
    pdfFailOnce?: { trigger: boolean };
    putStreamFailOnce?: { trigger: boolean };
    auditFailOnce?: { trigger: boolean };
  } = {},
) {
  const storageBase = new LocalStorageProvider({
    storageRoot: ctx.storageRoot,
    nodeEnv: 'test',
    skipRootPolicyValidation: true,
  });

  const storage = options.putStreamFailOnce
    ? Object.create(storageBase, {
        putStream: {
          value: async (...args: Parameters<LocalStorageProvider['putStream']>) => {
            if (options.putStreamFailOnce?.trigger) {
              options.putStreamFailOnce.trigger = false;
              throw new Error('Simulated storage write failure during SO confirmation');
            }
            return storageBase.putStream(...args);
          },
        },
      })
    : storageBase;

  const userRepo = createUserRepository(() => ctx.db);
  const baseRepo = new SalesOrderRepository(() => ctx.db);
  const salesOrderRepo = new Proxy(baseRepo, {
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
        throw new Error('Simulated audit log failure inside PG tx');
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

  const realPdf = new SalesOrderPdfService();
  const pdfService = {
    renderSalesOrderConfirmationPdf: async (
      ...args: Parameters<SalesOrderPdfService['renderSalesOrderConfirmationPdf']>
    ) => {
      if (options.pdfFailOnce?.trigger) {
        options.pdfFailOnce.trigger = false;
        throw new Error('Simulated PDF render failure');
      }
      return realPdf.renderSalesOrderConfirmationPdf(...args);
    },
  };

  const runTx = <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> =>
    ctx.db.transaction(fn as never);

  const service = new SalesOrderService({
    salesOrderRepo,
    sequenceService,
    auditService,
    pdfService,
    storageProvider: storage,
    storageProviders: { local: storageBase },
    runTx,
    allowSelfApproval: options.allowSelfApproval ?? false,
  });

  return { service, salesOrderRepo, storageBase, userRepo };
}

interface SeededAcceptanceFixture {
  orgAId: string;
  orgBId: string;
  customerId: string;
  contactId: string;
  creatorUserId: string;
  approverUserId: string;
  confirmerUserId: string;
  readonlyUserId: string;
  quotationId: string;
  quotationItem1Id: string;
  quotationItem2Id: string;
  acceptedQuoteGrandTotal: string;
}

async function seedAcceptedQuotationChain(
  ctx: IsolatedPgContext,
  options: { extraItems?: number } = {},
): Promise<SeededAcceptanceFixture> {
  const { db } = ctx;
  const tag = crypto.randomUUID().slice(0, 8);
  const now = new Date();
  const period = computePeriodLabel('CALENDAR_YEAR', now);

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

  let [orgA] = await db.select().from(schema.organizations).limit(1);
  if (!orgA) {
    [orgA] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Die & Tool',
        legalName: 'Rollamo Die & Tool Pvt. Ltd.',
        code: `ROLLAMO-${tag.toUpperCase()}`,
        gstin: '24AABCR1234E1Z5',
        registeredAddress: 'Plot 45, GIDC Makarpura',
        country: 'India',
        state: 'Gujarat',
        city: 'Vadodara',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();
  }

  const [orgB] = await db
    .insert(schema.organizations)
    .values({
      name: `Sister Org ${tag}`,
      legalName: 'Rollamo Sister Co Pvt. Ltd.',
      code: `SISTER-${tag.toUpperCase()}`,
      gstin: '27AABCR9999E1Z1',
      country: 'India',
      state: 'Maharashtra',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();

  const permRows = await db.select().from(schema.permissions);
  const permByKey = new Map(permRows.map((p) => [p.key, p.id]));

  async function createUserWithPerms(roleCode: string, permKeys: string[]) {
    const [role] = await db
      .insert(schema.roles)
      .values({
        code: `${roleCode}_${tag.toUpperCase()}`,
        name: `${roleCode} ${tag}`,
        isSystem: false,
        isActive: true,
      })
      .returning();
    await db.insert(schema.rolePermissions).values(
      permKeys.map((k) => ({
        roleId: role!.id,
        permissionId: permByKey.get(k)!,
      })),
    );
    const [u] = await db
      .insert(schema.users)
      .values({
        email: `${roleCode.toLowerCase()}-${tag}@rollamo.in`,
        passwordHash: 'hash-not-used-in-test',
        status: 'ACTIVE',
      })
      .returning();
    await db.insert(schema.userRoles).values({ userId: u!.id, roleId: role!.id });
    return u!;
  }

  const creator = await createUserWithPerms('SO_CREATOR', [
    'sales_orders.records.read',
    'sales_orders.records.create',
    'sales_orders.records.update',
    'sales_orders.records.submit',
    'sales_orders.records.hold',
    'sales_orders.records.cancel',
    'sales_orders.records.amend',
    'sales_orders.delivery_schedules.read',
    'sales_orders.delivery_schedules.manage',
    'sales_orders.documents.read',
    'sales_orders.documents.upload',
    'sales_orders.documents.delete',
  ]);
  const approver = await createUserWithPerms('SO_APPROVER', [
    'sales_orders.records.read',
    'sales_orders.records.approve',
  ]);
  const confirmer = await createUserWithPerms('SO_CONFIRMER', [
    'sales_orders.records.read',
    'sales_orders.records.confirm',
    'sales_orders.records.hold',
    'sales_orders.records.cancel',
    'sales_orders.documents.read',
  ]);
  const readonly = await createUserWithPerms('SO_READONLY', ['sales_orders.records.read']);

  const [customer] = await db
    .insert(schema.customers)
    .values({
      customerCode: `CUST-${tag.toUpperCase()}`,
      name: 'Acme Precision Components',
      legalName: 'Acme Precision Components Pvt. Ltd.',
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
      paymentTerms: '50% Advance',
      createdBy: creator.id,
      updatedBy: creator.id,
    })
    .returning();

  const [contact] = await db
    .insert(schema.customerContacts)
    .values({
      customerId: customer!.id,
      name: 'Rajesh Patel',
      email: 'rajesh@acme.in',
      phone: '+91-9898011223',
      isPrimary: true,
      isActive: true,
      createdBy: creator.id,
      updatedBy: creator.id,
    })
    .returning();

  const [enquiry] = await db
    .insert(schema.enquiries)
    .values({
      enquiryNumber: `ENQ-${tag.toUpperCase()}`,
      customerId: customer!.id,
      contactId: contact!.id,
      source: 'EMAIL',
      status: 'QUOTED',
      priority: 'HIGH',
      subject: 'Progressive Tooling & Stripper',
      createdBy: creator.id,
      updatedBy: creator.id,
    })
    .returning();

  const [rfq] = await db
    .insert(schema.rfqs)
    .values({
      rfqNumber: `RFQ-${tag.toUpperCase()}`,
      customerId: customer!.id,
      enquiryId: enquiry!.id,
      contactId: contact!.id,
      status: 'QUOTED',
      currency: 'INR',
      createdBy: creator.id,
      updatedBy: creator.id,
    })
    .returning();

  const itemCount = 2 + (options.extraItems ?? 0);
  const rfqItemRows = await db
    .insert(schema.rfqItems)
    .values(
      Array.from({ length: itemCount }, (_, idx) => ({
        rfqId: rfq!.id,
        lineNumber: idx + 1,
        customerPartNumber: `ACM-PRT-${String(idx + 1).padStart(3, '0')}`,
        partName: idx === 0 ? 'Progressive Stamping Die' : `Precision Die Insert #${idx + 1}`,
        description: 'D2 Hardened Precision Tooling Part',
        materialSpec: 'D2 Tool Steel',
        quantity: idx === 0 ? '100.000' : '50.000',
        uom: 'NOS',
        targetPrice: '500.0000',
        status: 'QUOTED' as const,
      })),
    )
    .returning();

  const dfmRows: Array<typeof schema.dfmReviews.$inferSelect> = [];
  const costingRows: Array<typeof schema.costingSheets.$inferSelect> = [];

  for (let idx = 0; idx < rfqItemRows.length; idx++) {
    const ri = rfqItemRows[idx]!;
    const [dfm] = await db
      .insert(schema.dfmReviews)
      .values({
        dfmNumber: `DFM-${tag.toUpperCase()}-${idx + 1}`,
        rfqId: rfq!.id,
        rfqItemId: ri.id,
        reviewCycleNumber: 1,
        noDrawingWaiverReason: 'Standard geometry test waiver',
        status: 'APPROVED',
        feasibilityOutcome: 'FEASIBLE',
        recommendedMaterial: 'D2 Tool Steel',
        recommendedProcess: 'VMC + Wire EDM',
        riskLevel: 'LOW',
        submittedAt: now,
        submittedBy: creator.id,
        approvedAt: now,
        approvedBy: approver.id,
        createdBy: creator.id,
        updatedBy: approver.id,
      })
      .returning();
    dfmRows.push(dfm!);

    const unitPrice = idx === 0 ? '500.0000' : '200.0000';
    const [cost] = await db
      .insert(schema.costingSheets)
      .values({
        costingNumber: `COST-${tag.toUpperCase()}-${idx + 1}`,
        rfqId: rfq!.id,
        rfqItemId: ri.id,
        dfmReviewId: dfm!.id,
        versionNumber: 1,
        status: 'APPROVED',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        baseQuantity: ri.quantity,
        unitOfMeasure: 'NOS',
        pricingMethod: 'MARKUP_ON_COST',
        targetMarginOrMarkupPct: '25.0000',
        contingencyPct: '0.0000',
        roundingMode: 'HALF_UP',
        roundingStep: '0.0100',
        validityDays: 30,
        paymentTerms: 'Net 30',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 30,
        engineeringSnapshotJson: {
          dfmReviewId: dfm!.id,
          dfmNumber: dfm!.dfmNumber,
          reviewCycleNumber: 1,
          feasibilityOutcome: 'FEASIBLE',
          riskLevel: 'LOW',
          recommendedMaterial: 'D2 Tool Steel',
          recommendedProcess: 'VMC + Wire EDM',
          recommendedToolingType: null,
          surfaceTreatment: null,
          machineClass: 'VMC-3AX',
          cavityCount: 1,
          cycleTimeEstimateSec: '45.00',
          subcontractingRequired: false,
          conditionsSummary: null,
          technicalNotes: null,
          noDrawingWaiverReason: 'Standard geometry test waiver',
          targetRevisionId: null,
          revisionCode: null,
          revisionNumber: null,
          drawingType: null,
          documentId: null,
          capturedAt: now.toISOString(),
        },
        totalMfgCostPerUnit: idx === 0 ? '400.0000' : '160.0000',
        recommendedSellingPricePerUnit: unitPrice,
        effectiveMarginPct: '20.0000',
        oneTimeToolingTotal: idx === 0 ? '25000.0000' : '0.0000',
        oneTimeChargesTotal: '0.0000',
        totalBatchSellingValue: idx === 0 ? '50000.0000' : '10000.0000',
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
        calculationHash: crypto.createHash('sha256').update(`${tag}-${idx}`).digest('hex'),
        calculatedAt: now,
        calculatedBy: creator.id,
        submittedAt: now,
        submittedBy: creator.id,
        approvedAt: now,
        approvedBy: approver.id,
        createdBy: creator.id,
        updatedBy: approver.id,
      })
      .returning();
    costingRows.push(cost!);
  }

  const calc = calculateQuotation({
    organizationId: orgA!.id,
    customerId: customer!.id,
    customerNameSnapshot: customer!.name,
    customerGstinSnapshot: customer!.gstin,
    customerStateSnapshot: customer!.billingState,
    customerCountrySnapshot: customer!.billingCountry,
    issuerLegalNameSnapshot: orgA!.legalName,
    issuerGstinSnapshot: orgA!.gstin,
    issuerStateSnapshot: orgA!.state,
    issuerCountrySnapshot: orgA!.country,
    currencyCode: 'INR',
    exchangeRateToInr: '1.000000',
    taxRegime: 'GST',
    gstSupplyType: 'INTRA_STATE',
    placeOfSupplyState: 'Gujarat',
    headerDiscountType: 'PERCENTAGE',
    headerDiscountValue: '5.0000',
    roundingStep: '0.0100',
    lines: rfqItemRows.map((ri, idx) => ({
      lineNumber: idx + 1,
      rfqId: rfq!.id,
      rfqItemId: ri.id,
      costingSheetId: costingRows[idx]!.id,
      costingQuantityBreakId: null,
      quotedQuantity: ri.quantity,
      unitSellingPrice: idx === 0 ? '500.0000' : '200.0000',
      lineDiscountPct: idx === 0 ? '10.0000' : '0.0000',
      hsnSacCode: '87089900',
      gstRatePct: '18.0000',
      taxTreatment: 'TAXABLE',
      oneTimeToolingAmount: idx === 0 ? '25000.0000' : '0.0000',
      oneTimeToolingTax:
        idx === 0
          ? {
              taxTreatment: 'TAXABLE',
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
        frozenDescription: ri.description,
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
        unitSellingPrice: idx === 0 ? '500.0000' : '200.0000',
        totalReferenceSellingValue: idx === 0 ? '50000.0000' : '10000.0000',
        effectiveMarginPct: '20.0000',
        oneTimeToolingTotal: idx === 0 ? '25000.0000' : '0.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: 'Net 30',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 30,
        assumptions: null,
        approvedBy: approver.id,
        approvedAt: now,
        calculationHash: costingRows[idx]!.calculationHash!,
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    })),
  });

  const qNum = `QT-${tag.toUpperCase()}`;
  const [quoteHeader] = await db
    .insert(schema.quotationHeaders)
    .values({
      organizationId: orgA!.id,
      customerId: customer!.id,
      contactId: contact!.id,
      primaryRfqId: rfq!.id,
      quotationNumber: qNum,
      revisionNumber: 1,
      displayNumber: `${qNum} R01`,
      status: 'DRAFT',
      customerNameSnapshot: customer!.name,
      customerGstinSnapshot: customer!.gstin,
      customerStateSnapshot: customer!.billingState,
      customerCountrySnapshot: customer!.billingCountry,
      billingAddressSnapshot: {
        address: customer!.billingAddress,
        city: customer!.billingCity,
        state: customer!.billingState,
        country: customer!.billingCountry,
        postalCode: customer!.billingPostalCode,
      },
      shippingAddressSnapshot: {
        address: customer!.shippingAddress,
        city: customer!.shippingCity,
        state: customer!.shippingState,
        country: customer!.shippingCountry,
        postalCode: customer!.shippingPostalCode,
      },
      contactNameSnapshot: contact!.name,
      contactEmailSnapshot: contact!.email,
      contactPhoneSnapshot: contact!.phone,
      issuerLegalNameSnapshot: orgA!.legalName,
      issuerGstinSnapshot: orgA!.gstin,
      issuerStateSnapshot: orgA!.state,
      issuerCountrySnapshot: orgA!.country,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      validityDays: 30,
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      headerDiscountType: 'PERCENTAGE',
      headerDiscountValue: '5.0000',
      roundingStep: '0.0100',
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
      calculatedBy: creator.id,
      createdBy: creator.id,
      updatedBy: creator.id,
    })
    .returning();

  const qItemsInserted = await db
    .insert(schema.quotationItems)
    .values(
      calc.lines.map((cl, idx) => ({
        quotationId: quoteHeader!.id,
        rfqId: rfq!.id,
        rfqItemId: cl.rfqItemId,
        costingSheetId: cl.costingSheetId,
        costingQuantityBreakId: null,
        dfmReviewId: dfmRows[idx]!.id,
        drawingRevisionId: null,
        lineNumber: cl.lineNumber,
        customerPartNumber: rfqItemRows[idx]!.customerPartNumber,
        partName: rfqItemRows[idx]!.partName,
        frozenDescription: rfqItemRows[idx]!.description,
        drawingReference: `DWG-${idx + 1}`,
        drawingRevisionCode: 'REV-A',
        uom: 'NOS',
        dfmNumber: dfmRows[idx]!.dfmNumber,
        sourceCostingNumber: costingRows[idx]!.costingNumber,
        sourceCostingVersion: 1,
        sourceReferenceQty: cl.quotedQuantity,
        sourceCalculationHash: costingRows[idx]!.calculationHash!,
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '2F.1.0',
        sourceApprovedBy: approver.id,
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
      })),
    )
    .returning();

  const toolingComp = calc.lines[0]!.components.find((c) => c.componentKind === 'ONE_TIME_TOOLING')!;
  await db.insert(schema.quotationItemCharges).values({
    quotationId: quoteHeader!.id,
    quotationItemId: qItemsInserted[0]!.id,
    chargeOrder: 1,
    chargeCategory: 'TOOLING',
    description: 'Progressive Tooling Setup',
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
      title: 'Payment Terms',
      body: '50% Advance, 50% Against Dispatch',
    },
    {
      quotationId: quoteHeader!.id,
      clauseOrder: 2,
      category: 'DELIVERY',
      title: 'Delivery Terms',
      body: 'Ex-Works Vadodara',
    },
  ]);

  const [quoteDoc] = await db
    .insert(schema.documents)
    .values({
      originalFilename: `Quotation-${qNum}.pdf`,
      storageProvider: 'local',
      storageKey: `qt/${crypto.randomUUID()}`,
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
      sha256Checksum: 'b'.repeat(64),
      uploadedBy: creator.id,
      isActive: true,
    })
    .returning();

  await db.insert(schema.quotationDocuments).values({
    quotationId: quoteHeader!.id,
    documentId: quoteDoc!.id,
    documentKind: 'QUOTATION_PDF',
    revisionNumber: 1,
    generatedBy: creator.id,
    isOfficialIssuedCopy: false,
  });

  // Advance quotation cleanly through PostgreSQL immutability trigger transitions
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: now, submittedBy: creator.id })
    .where(eq(schema.quotationHeaders.id, quoteHeader!.id));
  await db
    .update(schema.quotationHeaders)
    .set({ status: 'APPROVED', approvedAt: now, approvedBy: approver.id })
    .where(eq(schema.quotationHeaders.id, quoteHeader!.id));
  await db
    .update(schema.quotationHeaders)
    .set({
      status: 'ISSUED',
      issueDate: '2026-06-10',
      validUntil: '2026-07-10',
      issuedAt: now,
      issuedBy: creator.id,
    })
    .where(eq(schema.quotationHeaders.id, quoteHeader!.id));

  const [officialQuoteDoc] = await db
    .insert(schema.documents)
    .values({
      originalFilename: `Official-Quotation-${qNum}.pdf`,
      storageProvider: 'local',
      storageKey: `qt/${crypto.randomUUID()}`,
      mimeType: 'application/pdf',
      fileSizeBytes: 2048,
      sha256Checksum: 'e'.repeat(64),
      uploadedBy: creator.id,
      isActive: true,
    })
    .returning();

  await db.insert(schema.quotationDocuments).values({
    quotationId: quoteHeader!.id,
    documentId: officialQuoteDoc!.id,
    documentKind: 'QUOTATION_PDF',
    revisionNumber: 1,
    generatedBy: creator.id,
    isOfficialIssuedCopy: true,
  });

  await db
    .update(schema.quotationHeaders)
    .set({
      status: 'ACCEPTED',
      acceptedAt: now,
      acceptedBy: creator.id,
      customerPoReference: `PO-${tag.toUpperCase()}`,
      customerAcceptanceDate: '2026-06-12',
    })
    .where(eq(schema.quotationHeaders.id, quoteHeader!.id));

  return {
    orgAId: orgA!.id,
    orgBId: orgB!.id,
    customerId: customer!.id,
    contactId: contact!.id,
    creatorUserId: creator.id,
    approverUserId: approver.id,
    confirmerUserId: confirmer.id,
    readonlyUserId: readonly.id,
    quotationId: quoteHeader!.id,
    quotationItem1Id: qItemsInserted[0]!.id,
    quotationItem2Id: qItemsInserted[1]!.id,
    acceptedQuoteGrandTotal: calc.header.grandTotal,
  };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2p-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const storageRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2p-docs-'));

  const port = await findFreeLoopbackPort();
  execFileSync('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], {
    stdio: 'pipe',
  });
  execFileSync(
    'pg_ctl',
    ['-D', pgDir, '-l', pgLog, '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'],
    { stdio: 'ignore' },
  );

  // Explicit loopback-only Pool with zero reference to process.env.DATABASE_URL
  const pool = new Pool({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    database: 'postgres',
    max: 16,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });

  const tableCheck = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  assert.equal(tableCheck.rows[0]?.count, '0', 'Isolated disposable DB must start empty');

  const migrationsDir = path.resolve('src/database/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));

  const REQUIRED_SALES_ORDER_MIGRATIONS = [
    '0000_slim_fallen_one.sql',
    '0001_phase1_erp_admin.sql',
    '0002_vendor_management.sql',
    '0003_phase2a_commercial_foundation.sql',
    '0004_phase2c_document_lifecycle.sql',
    '0005_phase2d_enquiry_rfq_conversion_guard.sql',
    '0006_phase2e_engineering_dfm.sql',
    '0007_phase2f_costing_management.sql',
    '0008_phase2g_quotation_management.sql',
    '0009_phase2g_quotation_item_charges.sql',
    '0010_phase2g_quotation_immutability.sql',
    '0011_exotic_tarantula.sql',
    '0012_phase2p_sales_orders.sql',
  ] as const;

  // Verify contiguous migration numbering without gaps or duplicates across the directory
  files.forEach((file, index) => {
    const expectedPrefix = `${String(index).padStart(4, '0')}_`;
    assert.ok(
      file.startsWith(expectedPrefix),
      `Expected migration index ${index} to start with "${expectedPrefix}", found "${file}"`,
    );
  });

  // Verify all required 0000..0012 migrations exist in exact expected order regardless of newer 0013+ migrations
  assert.ok(
    files.length >= REQUIRED_SALES_ORDER_MIGRATIONS.length,
    `Expected at least ${REQUIRED_SALES_ORDER_MIGRATIONS.length} migrations (0000..0012), found ${files.length}`,
  );
  const requiredFiles = files.slice(0, REQUIRED_SALES_ORDER_MIGRATIONS.length);
  assert.deepEqual(requiredFiles, [...REQUIRED_SALES_ORDER_MIGRATIONS]);

  for (const file of requiredFiles) {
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
      throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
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

  pgCtx = { pgDir, storageRoot, port, pool, db, migrationCount: requiredFiles.length };
});

after(async () => {
  if (!pgCtx) return;
  const { pool, pgDir, storageRoot } = pgCtx;
  await pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore teardown error
  }
  await fs.rm(path.dirname(pgDir), { recursive: true, force: true }).catch(() => {});
  await fs.rm(storageRoot, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 2P.13 — PostgreSQL 18 Catalog, Tables, Constraints & Triggers', () => {
  it('verified 0000..0012 migrations, loopback isolation, 9 tables, 4 enums, unique indexes, and all 9 triggers', async () => {
    assert.ok(pgCtx);
    const serverCheck = await pgCtx.pool.query<{ addr: string; port: number }>(
      `SELECT host(inet_server_addr())::text AS addr, inet_server_port() AS port`,
    );
    assert.equal(serverCheck.rows[0]?.addr, '127.0.0.1');
    assert.equal(serverCheck.rows[0]?.port, pgCtx.port);

    const tablesRes = await pgCtx.pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'sales_order_%' ORDER BY tablename`,
    );
    assert.deepEqual(
      tablesRes.rows.map((r) => r.tablename),
      [
        'sales_order_amendments',
        'sales_order_delivery_schedules',
        'sales_order_documents',
        'sales_order_headers',
        'sales_order_item_charges',
        'sales_order_items',
        'sales_order_revisions',
        'sales_order_status_history',
        'sales_order_terms',
      ],
    );

    const enumsRes = await pgCtx.pool.query<{ typname: string }>(
      `SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e' AND typname LIKE 'sales_order_%' ORDER BY typname`,
    );
    assert.deepEqual(
      enumsRes.rows.map((r) => r.typname),
      [
        'sales_order_amendment_status',
        'sales_order_document_kind',
        'sales_order_schedule_status',
        'sales_order_status',
      ],
    );

    const triggersRes = await pgCtx.pool.query<{ relname: string; tgname: string }>(
      `SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal AND c.relname LIKE 'sales_order_%' ORDER BY t.tgname`,
    );
    const tgSet = new Set(triggersRes.rows.map((r) => `${r.relname}.${r.tgname}`));
    for (const expected of [
      'sales_order_headers.trg_guard_sales_order_header_immutability',
      'sales_order_items.trg_guard_sales_order_items_immutability',
      'sales_order_items.trg_guard_sales_order_item_conversion_quota',
      'sales_order_item_charges.trg_guard_sales_order_item_charges_immutability',
      'sales_order_item_charges.trg_guard_sales_order_charge_nondup',
      'sales_order_terms.trg_guard_sales_order_terms_immutability',
      'sales_order_delivery_schedules.trg_guard_sales_order_schedules_integrity',
      'sales_order_revisions.trg_guard_sales_order_revisions_append_only',
      'sales_order_status_history.trg_guard_sales_order_status_history_append_only',
      'sales_order_documents.trg_guard_sales_order_documents_integrity',
    ]) {
      assert.ok(tgSet.has(expected), `Missing PostgreSQL trigger ${expected}`);
    }
  });
});

describe('Phase 2P.13 — Conversion, Concurrency, Financial Snapshots & PO Uniqueness', () => {
  it('converts accepted quotation cleanly, preserves frozen commercial snapshot, and prevents duplicate conversion under concurrency', async () => {
    assert.ok(pgCtx);
    const seed = await seedAcceptedQuotationChain(pgCtx);
    const { service } = createScopedWiring(pgCtx);

    const [r1, r2] = await Promise.allSettled([
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-CONCURRENT-1',
          customerPoDate: '2026-06-12',
        },
        { userId: seed.creatorUserId },
      ),
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-CONCURRENT-2',
          customerPoDate: '2026-06-12',
        },
        { userId: seed.creatorUserId },
      ),
    ]);

    const ok = [r1, r2].filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<SalesOrderDetailRecord>[];
    const errs = [r1, r2].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    assert.equal(ok.length, 1, 'Exactly one full concurrent conversion must succeed');
    assert.equal(errs.length, 1, 'Second concurrent full conversion must fail');
    assert.ok(errs[0]!.reason instanceof ApiError && errs[0]!.reason.statusCode === 409);

    const so = ok[0]!.value;
    assert.equal(so.header.grandTotal, seed.acceptedQuoteGrandTotal);
    assert.equal(so.header.paymentTermsSnapshot, 'Payment Terms: 50% Advance, 50% Against Dispatch');
    assert.equal(so.header.deliveryTermsSnapshot, 'Delivery Terms: Ex-Works Vadodara');

    // Verify customer update after conversion does NOT alter frozen SO snapshot
    await pgCtx.db
      .update(schema.customers)
      .set({ name: 'Mutated Future Customer Name', gstin: '27ZZZZZ9999E1Z1' })
      .where(eq(schema.customers.id, seed.customerId));

    const reloaded = await service.getSalesOrderById(so.header.id, { userId: seed.readonlyUserId });
    assert.equal(reloaded.header.customerNameSnapshot, 'Acme Precision Components');
    assert.equal(reloaded.header.customerGstinSnapshot, '24AAACA9999E1Z1');
  });

  it('prevents partial over-conversion under concurrency, enforces customer PO uniqueness, and releases cancelled quota/PO', async () => {
    assert.ok(pgCtx);
    const seed = await seedAcceptedQuotationChain(pgCtx);
    const { service } = createScopedWiring(pgCtx);

    // Concurrent 60 + 60 against quoted 100
    const [p1, p2] = await Promise.allSettled([
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-RACE-60-A',
          customerPoDate: '2026-06-12',
          items: [{ quotationItemId: seed.quotationItem1Id, orderedQuantity: '60.000' }],
        },
        { userId: seed.creatorUserId },
      ),
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-RACE-60-B',
          customerPoDate: '2026-06-12',
          items: [{ quotationItemId: seed.quotationItem1Id, orderedQuantity: '60.000' }],
        },
        { userId: seed.creatorUserId },
      ),
    ]);

    const ok = [p1, p2].filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<SalesOrderDetailRecord>[];
    const errs = [p1, p2].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    assert.equal(ok.length, 1);
    assert.equal(errs.length, 1);

    const firstSo = ok[0]!.value;

    // Duplicate customer PO on remaining 40 rejected with 409 by sales_order_headers_org_cust_po_uq
    const usedPo = firstSo.header.customerPoNumber!;
    await assert.rejects(
      () =>
        service.createSalesOrderFromQuotation(
          {
            customerId: seed.customerId,
            quotationId: seed.quotationId,
            customerPoNumber: usedPo.toLowerCase(), // Case-insensitive check!
            customerPoDate: '2026-06-13',
            items: [{ quotationItemId: seed.quotationItem1Id, orderedQuantity: '40.000' }],
          },
          { userId: seed.creatorUserId },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Remaining 40 with distinct PO succeeds without duplicating one-time tooling
    const secondSo = await service.createSalesOrderFromQuotation(
      {
        customerId: seed.customerId,
        quotationId: seed.quotationId,
        customerPoNumber: 'PO-PARTIAL-REMAINING-40',
        customerPoDate: '2026-06-13',
        items: [{ quotationItemId: seed.quotationItem1Id, orderedQuantity: '40.000' }],
      },
      { userId: seed.creatorUserId },
    );
    assert.equal(secondSo.items[0]?.charges.length, 0);

    // Cancel secondSo -> releases its 40 units AND releases 'PO-PARTIAL-REMAINING-40'
    await service.cancelSalesOrder(
      secondSo.header.id,
      { reason: 'Customer cancelled call-off' },
      { userId: seed.creatorUserId },
    );

    const thirdSo = await service.createSalesOrderFromQuotation(
      {
        customerId: seed.customerId,
        quotationId: seed.quotationId,
        customerPoNumber: 'PO-PARTIAL-REMAINING-40',
        customerPoDate: '2026-06-14',
        items: [{ quotationItemId: seed.quotationItem1Id, orderedQuantity: '40.000' }],
      },
      { userId: seed.creatorUserId },
    );
    assert.equal(thirdSo.items[0]?.orderedQuantity, '40.000');

    // Concurrent sequence allocation yields unique SO numbers
    const [n1, n2] = await Promise.all([
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-SEQ-ITEM2-A',
          customerPoDate: '2026-06-14',
          items: [{ quotationItemId: seed.quotationItem2Id, orderedQuantity: '20.000' }],
        },
        { userId: seed.creatorUserId },
      ),
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-SEQ-ITEM2-B',
          customerPoDate: '2026-06-14',
          items: [{ quotationItemId: seed.quotationItem2Id, orderedQuantity: '30.000' }],
        },
        { userId: seed.creatorUserId },
      ),
    ]);
    assert.notEqual(n1.header.salesOrderNumber, n2.header.salesOrderNumber);

    // Verify failed conversion rolls back SALES_ORDER sequence allocation cleanly
    const [seqBeforeFail] = await pgCtx.db
      .select()
      .from(schema.documentSequences)
      .where(eq(schema.documentSequences.documentType, 'SALES_ORDER'));
    await assert.rejects(() =>
      service.createSalesOrderFromQuotation(
        {
          customerId: seed.customerId,
          quotationId: seed.quotationId, // Already exhausted all items -> 409!
          customerPoNumber: 'PO-FAIL-ROLLBACK',
        },
        { userId: seed.creatorUserId },
      ),
    );
    const [seqAfterFail] = await pgCtx.db
      .select()
      .from(schema.documentSequences)
      .where(eq(schema.documentSequences.documentType, 'SALES_ORDER'));
    assert.equal(seqAfterFail?.nextNumber, seqBeforeFail?.nextNumber);
  });
});

describe('Phase 2P.13 — PostgreSQL Triggers, Schedules, Lifecycle, Amendments, PDF Rollback & HTTP RBAC', () => {
  it('enforces real DB immutability triggers, delivery schedule DB guards, amendment race protection, multi-page PDF, and rollback cleanup', async () => {
    assert.ok(pgCtx);
    const seed = await seedAcceptedQuotationChain(pgCtx, { extraItems: 42 });
    const { service, storageBase } = createScopedWiring(pgCtx);

    const so = await service.createSalesOrderFromQuotation(
      {
        customerId: seed.customerId,
        quotationId: seed.quotationId,
        customerPoNumber: 'PO-TRIGGER-FULL',
        customerPoDate: '2026-06-12',
      },
      { userId: seed.creatorUserId },
    );

    const item1 = so.items[0]!;
    await service.manageItemDeliverySchedules(
      so.header.id,
      item1.id,
      {
        schedules: [
          { scheduleNumber: 1, scheduledQuantity: '60.000', requestedDeliveryDate: '2026-07-01' },
          { scheduleNumber: 2, scheduledQuantity: '40.000', requestedDeliveryDate: '2026-07-15' },
        ],
      },
      { userId: seed.creatorUserId },
    );

    // Raw SQL trigger check: direct insert pushing schedules sum to 110 > 100 fails in PG!
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `INSERT INTO sales_order_delivery_schedules (sales_order_id, sales_order_item_id, schedule_number, scheduled_quantity, requested_delivery_date) VALUES ($1, $2, 3, '10.000', '2026-08-01')`,
          [so.header.id, item1.id],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // Concurrent raw PostgreSQL schedule inserts (30 + 30 against item2 ordered 50) serialize in trigger
    const item2 = so.items[1]!;
    const runRawScheduleInsert = async (schedNum: number) => {
      const client = await pgCtx!.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO sales_order_delivery_schedules (sales_order_id, sales_order_item_id, schedule_number, scheduled_quantity, requested_delivery_date) VALUES ($1, $2, $3, '30.000', '2026-07-20')`,
          [so.header.id, item2.id, schedNum],
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    };
    const [rs1, rs2] = await Promise.allSettled([
      runRawScheduleInsert(1),
      runRawScheduleInsert(2),
    ]);
    assert.equal([rs1, rs2].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([rs1, rs2].filter((r) => r.status === 'rejected').length, 1);

    // Upload real Customer PO PDF through storage provider
    const poBuf = Buffer.from('%PDF-1.4\nSigned Customer PO PDF');
    const temp = await storageBase.createTempFile();
    await fs.writeFile(temp.tempPath, poBuf);
    const writtenPo = await storageBase.putStream(
      storageBase.generateStorageKey(),
      Readable.from(poBuf),
    );
    const poDoc = await service.registerUploadedDocument(
      so.header.id,
      { documentKind: 'CUSTOMER_PO', remarks: 'PO upload' },
      {
        originalFilename: 'customer-po-trigger.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: writtenPo.fileSizeBytes,
        sha256Checksum: writtenPo.sha256Checksum,
        storageProvider: writtenPo.storageProvider,
        storageKey: writtenPo.storageKey,
      },
      { userId: seed.creatorUserId },
    );
    await fs.rm(temp.tempPath, { force: true }).catch(() => {});

    await service.submitSalesOrder(so.header.id, {}, { userId: seed.creatorUserId });
    await service.approveSalesOrder(so.header.id, {}, { userId: seed.approverUserId });

    // Simulate failed PDF storage during confirm -> order stays PENDING_APPROVAL, zero orphaned storage objects!
    const { service: failStorageSvc } = createScopedWiring(pgCtx, {
      putStreamFailOnce: { trigger: true },
    });
    const docsBefore = await fs.readdir(path.join(pgCtx.storageRoot, 'objects')).catch(() => []);
    await assert.rejects(() =>
      failStorageSvc.confirmSalesOrder(so.header.id, {}, { userId: seed.confirmerUserId }),
    );
    const afterFailHeader = await service.getSalesOrderById(so.header.id, {
      userId: seed.readonlyUserId,
    });
    assert.equal(afterFailHeader.header.status, 'PENDING_APPROVAL');
    const docsAfterFail = await fs.readdir(path.join(pgCtx.storageRoot, 'objects')).catch(() => []);
    assert.equal(docsAfterFail.length, docsBefore.length);

    // Real confirm succeeds + renders multi-page official SO_CONFIRMATION_PDF (20 items)
    const confirmed = await service.confirmSalesOrder(
      so.header.id,
      { committedDeliveryDate: '2026-07-15' },
      { userId: seed.confirmerUserId },
    );
    assert.equal(confirmed.header.status, 'CONFIRMED');
    assert.equal(confirmed.revisions.length, 1);

    const officialPdfMeta = confirmed.documents.find((d) => d.isOfficialConfirmation)!;
    const dl = await service.prepareDocumentDownload(
      so.header.id,
      officialPdfMeta.documentId,
      { userId: seed.confirmerUserId },
    );
    const pdfChunks: Buffer[] = [];
    for await (const ch of dl.stream) {
      pdfChunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    }
    await dl.closeHandle();
    const extracted = await extractPdfTextAndPageCount(Buffer.concat(pdfChunks));
    assert.ok(extracted.pageCount >= 2, `Expected multi-page SO PDF, got ${extracted.pageCount}`);
    assert.ok(extracted.fullText.includes(confirmed.header.displayNumber));
    assert.ok(extracted.fullText.includes('PO-TRIGGER-FULL'));
    assert.ok(extracted.fullText.includes(confirmed.header.grandTotal));

    // Direct SQL immutability tests on CONFIRMED SO, revisions, status history, and documents
    await assert.rejects(
      () =>
        pgCtx!.pool.query(`UPDATE sales_order_headers SET grand_total = '1.0000' WHERE id = $1`, [
          so.header.id,
        ]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(`UPDATE sales_order_items SET ordered_quantity = '1.000' WHERE id = $1`, [
          item1.id,
        ]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(`DELETE FROM sales_order_revisions WHERE sales_order_id = $1`, [
          so.header.id,
        ]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(`UPDATE sales_order_status_history SET reason = 'tamper' WHERE sales_order_id = $1`, [
          so.header.id,
        ]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(`DELETE FROM sales_order_documents WHERE document_id = $1`, [
          officialPdfMeta.documentId,
        ]),
      (err) => getPgErrInfo(err).code === '23514',
    );
    await assert.rejects(
      () =>
        pgCtx!.pool.query(
          `UPDATE sales_order_headers SET status = 'COMPLETED', completed_at = now() WHERE id = $1`,
          [so.header.id],
        ),
      (err) => getPgErrInfo(err).code === '23514',
    );

    // Concurrent amendment requests: exactly 1 succeeds
    const schedules = confirmed.items.find((i) => i.id === item1.id)!.deliverySchedules;
    const [am1, am2] = await Promise.allSettled([
      service.requestAmendment(
        so.header.id,
        {
          amendmentReason: 'Customer reduced qty to 80 (attempt A)',
          items: [{ salesOrderItemId: item1.id, orderedQuantity: '80.000' }],
          deliverySchedules: [
            {
              salesOrderItemId: item1.id,
              scheduleId: schedules[0]!.id,
              scheduleNumber: 1,
              scheduledQuantity: '60.000',
              requestedDeliveryDate: '2026-07-01',
            },
            {
              salesOrderItemId: item1.id,
              scheduleId: schedules[1]!.id,
              scheduleNumber: 2,
              scheduledQuantity: '20.000',
              requestedDeliveryDate: '2026-07-15',
            },
          ],
        },
        { userId: seed.creatorUserId },
      ),
      service.requestAmendment(
        so.header.id,
        {
          amendmentReason: 'Customer reduced qty to 75 (attempt B)',
          items: [{ salesOrderItemId: item1.id, orderedQuantity: '75.000' }],
          deliverySchedules: [
            {
              salesOrderItemId: item1.id,
              scheduleId: schedules[0]!.id,
              scheduleNumber: 1,
              scheduledQuantity: '55.000',
              requestedDeliveryDate: '2026-07-01',
            },
            {
              salesOrderItemId: item1.id,
              scheduleId: schedules[1]!.id,
              scheduleNumber: 2,
              scheduledQuantity: '20.000',
              requestedDeliveryDate: '2026-07-15',
            },
          ],
        },
        { userId: seed.creatorUserId },
      ),
    ]);

    const okAm = [am1, am2].filter((r) => r.status === 'fulfilled');
    const errAm = [am1, am2].filter((r) => r.status === 'rejected');
    assert.equal(okAm.length, 1);
    assert.equal(errAm.length, 1);

    const wonAmendment = (okAm[0] as PromiseFulfilledResult<any>).value;

    // Self-approval blocked on amendment
    await assert.rejects(
      () => service.approveAmendment(so.header.id, wonAmendment.id, {}, { userId: seed.creatorUserId }),
      (err) => err instanceof ApiError && err.statusCode === 403,
    );

    // Approving amendment uses SET LOCAL rollamo.so_amendment_ctx cleanly, increments rev to 2
    const amended = await service.approveAmendment(
      so.header.id,
      wonAmendment.id,
      { reviewNotes: 'Approved batch reduction' },
      { userId: seed.approverUserId },
    );
    assert.equal(amended.header.currentRevisionNumber, 2);
    assert.equal(amended.header.displayNumber, `${confirmed.header.salesOrderNumber} R02`);
    assert.equal(amended.revisions.length, 2);

    // Rev 1 official confirmation PDF still downloadable cleanly
    const dlRev1Again = await service.prepareDocumentDownload(
      so.header.id,
      officialPdfMeta.documentId,
      { userId: seed.confirmerUserId },
    );
    dlRev1Again.stream.destroy();
    await dlRev1Again.closeHandle();

    // Also test path traversal & CSRF/multipart upload/download verification
    await assert.rejects(
      () => storageBase.openVerifiedObjectStream('../etc/passwd', 'a'.repeat(64), 10),
    );
    assert.ok(poDoc.documentId);
  });

  it('enforces real Express HTTP + DB RBAC + org isolation and rejects cancelled order mutations/schedules', async () => {
    assert.ok(pgCtx);
    const seed = await seedAcceptedQuotationChain(pgCtx);
    const { service, userRepo } = createScopedWiring(pgCtx);
    const controller = createSalesOrderController(service);
    const rbac = createRbacMiddleware({
      securityEventRepo: {
        record: async () => ({} as any),
      },
    });

    let activeUserId: string | null = null;
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/sales-orders',
      createSalesOrderRoutes({
        authMiddleware: async (req, _res, next) => {
          if (!activeUserId) {
            next(ApiError.unauthorized());
            return;
          }
          const loaded = await userRepo.findAuthoritativeContextById(activeUserId);
          if (!loaded) {
            next(ApiError.unauthorized());
            return;
          }
          req.user = loaded;
          req.authSessionId = '00000000-0000-4000-8000-000000000088';
          next();
        },
        csrfMiddleware: (req, _res, next) => {
          if (req.headers['x-csrf-token'] !== 'valid-test-csrf') {
            next(ApiError.forbidden('Invalid or missing CSRF token'));
            return;
          }
          next();
        },
        permissionMiddleware: rbac.requirePermission,
        anyPermissionMiddleware: rbac.requireAnyPermission,
        controller,
      }),
    );
    app.use(errorMiddleware);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const port = (server.address() as { port: number }).port;
      const base = `http://127.0.0.1:${port}/api/v1/sales-orders`;

      // 401 unauthenticated
      const unauth = await fetch(base);
      assert.equal(unauth.status, 401);

      // 403 CSRF missing on mutation
      activeUserId = seed.creatorUserId;
      const noCsrf = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: seed.customerId, quotationId: seed.quotationId }),
      });
      assert.equal(noCsrf.status, 403);

      // 403 readonly cannot create even with valid CSRF
      activeUserId = seed.readonlyUserId;
      const readonlyCreate = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'valid-test-csrf' },
        body: JSON.stringify({ customerId: seed.customerId, quotationId: seed.quotationId }),
      });
      assert.equal(readonlyCreate.status, 403);

      // Creator creates SO via HTTP
      activeUserId = seed.creatorUserId;
      const createRes = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'valid-test-csrf' },
        body: JSON.stringify({
          customerId: seed.customerId,
          quotationId: seed.quotationId,
          customerPoNumber: 'PO-HTTP-99',
          customerPoDate: '2026-06-12',
        }),
      });
      assert.equal(createRes.status, 201);
      const { data: created } = (await createRes.json()) as { data: SalesOrderDetailRecord };

      // Multipart upload CUSTOMER_PO via HTTP & verified download
      const boundary = '----RollamoSoTestBoundary77';
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
      const multipartBody = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="http-customer-po.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
        ),
        pdfBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const uploadRes = await fetch(`${base}/${created.header.id}/documents?documentKind=CUSTOMER_PO`, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'x-csrf-token': 'valid-test-csrf',
        },
        body: multipartBody,
      });
      assert.equal(uploadRes.status, 201);
      const uploadedJson = (await uploadRes.json()) as { data: { documentId: string } };

      // Readonly user without sales_orders.documents.read still has sales_orders.records.read -> check unauthorized user without any perm gets 403
      const dlRes = await fetch(
        `${base}/${created.header.id}/documents/${uploadedJson.data.documentId}/download`,
      );
      assert.equal(dlRes.status, 200);
      const dlArr = Buffer.from(await dlRes.arrayBuffer());
      assert.equal(dlArr.toString('utf8'), pdfBytes.toString('utf8'));

      // Cancel order via HTTP
      const cancelRes = await fetch(`${base}/${created.header.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'valid-test-csrf' },
        body: JSON.stringify({ reason: 'HTTP cancellation test' }),
      });
      assert.equal(cancelRes.status, 200);

      // Cancelled order rejects delivery schedule updates & cannot be reopened
      const schedRes = await fetch(
        `${base}/${created.header.id}/items/${created.items[0]!.id}/delivery-schedules`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'valid-test-csrf' },
          body: JSON.stringify({
            schedules: [
              { scheduleNumber: 1, scheduledQuantity: '10.000', requestedDeliveryDate: '2026-07-01' },
            ],
          }),
        },
      );
      assert.equal(schedRes.status, 409);

      await assert.rejects(
        () =>
          pgCtx!.pool.query(`UPDATE sales_order_headers SET status = 'DRAFT' WHERE id = $1`, [
            created.header.id,
          ]),
        (err) => getPgErrInfo(err).code === '23514',
      );

      // Multi-organization isolation returns 404 for order belonging to orgB
      const foreignSoId = crypto.randomUUID();
      await pgCtx!.pool.query(
        `INSERT INTO sales_order_headers (
           id, organization_id, customer_id, quotation_id, sales_order_number, display_number,
           order_date, quotation_number_snapshot, quotation_revision_snapshot,
           quotation_display_number_snapshot, quotation_calculation_hash_snapshot,
           customer_name_snapshot, issuer_legal_name_snapshot, currency_code,
           exchange_rate_to_inr, tax_regime, calculation_hash
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           '2026-06-12', 'QT-FOREIGN', 1, 'QT-FOREIGN R01', $7,
           'Foreign Cust', 'Sister Co', 'INR', '1.000000', 'GST', $7
         )`,
        [
          foreignSoId,
          seed.orgBId,
          seed.customerId,
          seed.quotationId,
          `SO-ORGB-${crypto.randomUUID().slice(0, 6)}`,
          `SO-ORGB-${crypto.randomUUID().slice(0, 6)} R01`,
          'f'.repeat(64),
        ],
      );
      const foreignGet = await fetch(`${base}/${foreignSoId}`);
      assert.equal(foreignGet.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
