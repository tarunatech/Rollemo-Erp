import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { calculateQuotation } from '../modules/quotations/quotation.calculator.js';

const { Pool } = pg;

const SCREENSHOT_DIR =
  'C:/Users/Ronak/.gemini/antigravity/brain/6dc6e3e8-d359-4f07-97ae-96ac04382936/scratch/phase2r-e2e';
const DEFAULT_CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEFAULT_PUPPETEER_ESM =
  'C:\\Users\\Ronak\\AppData\\Local\\npm-cache\\_npx\\668c188756b835f3\\node_modules\\puppeteer\\lib\\esm\\puppeteer\\puppeteer.js';
const TEST_PASSWORD = 'Rollamo#Phase2R!E2E';

interface NetworkIssue {
  url: string;
  method: string;
  status: number;
  expectedNegative: boolean;
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Unable to allocate free port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 45_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) {
        return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function setInputValue(page: any, selector: string, value: string): Promise<void> {
  await page.waitForSelector(selector, { visible: true, timeout: 15_000 });
  await page.focus(selector);
  await page.evaluate(
    (sel: string, val: string) => {
      const el = document.querySelector(sel) as HTMLInputElement | null;
      if (!el) throw new Error(`Missing element ${sel}`);
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      descriptor?.set?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    selector,
    value,
  );
}

async function setInputByLabel(page: any, labelText: string, value: string): Promise<void> {
  await page.waitForFunction(
    (text: string) =>
      Array.from(document.querySelectorAll('label')).some((l) =>
        (l.textContent ?? '').includes(text),
      ),
    { timeout: 15_000 },
    labelText,
  );
  const ok = await page.evaluate(
    (text: string, val: string) => {
      const label = Array.from(document.querySelectorAll('label')).find((l) =>
        (l.textContent ?? '').includes(text),
      );
      if (!label) return false;
      const htmlFor = label.getAttribute('for');
      const input = (
        htmlFor
          ? document.getElementById(htmlFor)
          : label.parentElement?.querySelector('input, textarea')
      ) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!input) return false;
      const proto =
        input instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      descriptor?.set?.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    labelText,
    value,
  );
  assert.ok(ok, `Failed to find input by label "${labelText}"`);
}

async function clickButtonByText(page: any, text: string, exact = false): Promise<void> {
  await page.waitForFunction(
    (txt: string, isExact: boolean) =>
      Array.from(document.querySelectorAll('button, a')).some((el) => {
        const content = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        const visible = (el as HTMLElement).offsetParent !== null;
        if (!visible) return false;
        return isExact ? content === txt : content.includes(txt);
      }),
    { timeout: 15_000 },
    text,
    exact,
  );

  const clicked = await page.evaluate(
    (txt: string, isExact: boolean) => {
      const el = Array.from(document.querySelectorAll('button, a')).find((node) => {
        const content = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        const visible = (node as HTMLElement).offsetParent !== null;
        if (!visible) return false;
        return isExact ? content === txt : content.includes(txt);
      }) as HTMLElement | undefined;
      if (!el) return false;
      el.click();
      return true;
    },
    text,
    exact,
  );
  assert.ok(clicked, `Unable to click button/link with text "${text}"`);
}

async function waitForBodyText(page: any, text: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    (txt: string) => (document.body.innerText ?? '').includes(txt),
    { timeout },
    text,
  );
}

async function loginViaUi(page: any, webUrl: string, email: string, password: string): Promise<void> {
  await page.goto(`${webUrl}/login`, { waitUntil: 'networkidle2' });
  await setInputValue(page, 'input[type="email"]', email);
  await setInputValue(page, 'input[type="password"]', password);
  await Promise.all([
    page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 15_000 }),
    clickButtonByText(page, 'Sign In'),
  ]);
  await waitForBodyText(page, email);
}

async function signOutViaUi(page: any, webUrl: string): Promise<void> {
  await page.waitForNetworkIdle({ idleTime: 300, timeout: 5_000 }).catch(() => {});
  await clickButtonByText(page, 'Sign Out');
  await page.waitForFunction(() => window.location.pathname.includes('/login'), { timeout: 15_000 });
  await page.goto(`${webUrl}/login`, { waitUntil: 'networkidle2' });
}

async function run(): Promise<void> {
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2r-e2e-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const storageRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2r-e2e-uploads-'));
  const poPdfPath = path.join(storageRoot, 'bev-customer-po-e2e.pdf');

  await fs.writeFile(
    poPdfPath,
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8'),
  );

  let pool: pg.Pool | null = null;
  let server: http.Server | null = null;
  let closeAppPool: (() => Promise<void>) | null = null;
  let viteProc: ChildProcess | null = null;
  let browser: any = null;

  try {
    const pgPort = await findFreePort();
    const apiPort = await findFreePort();
    const webPort = await findFreePort();
    const webOrigin = `http://127.0.0.1:${webPort}`;

    execFileSync('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], {
      stdio: 'pipe',
    });
    execFileSync(
      'pg_ctl',
      ['-D', pgDir, '-l', pgLog, '-o', `-p ${pgPort} -h 127.0.0.1`, '-w', 'start'],
      { stdio: 'ignore' },
    );

    const pgUrl = `postgresql://postgres@127.0.0.1:${pgPort}/postgres`;
    pool = new Pool({
      host: '127.0.0.1',
      port: pgPort,
      user: 'postgres',
      database: 'postgres',
      max: 16,
    });

    const migrationsDir = path.resolve('src/database/migrations');
    const migrationFiles = (await fs.readdir(migrationsDir))
      .filter((f) => /^\d{4}_.*\.sql$/.test(f))
      .sort((a, b) => a.localeCompare(b));
    for (const file of migrationFiles) {
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      const stmts = sql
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

    const passwordHash = await argon2.hash(TEST_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });

    const [org] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Die & Tool Pvt. Ltd.',
        legalName: 'Rollamo Die & Tool Pvt. Ltd.',
        code: 'ROLLAMO-E2E',
        gstin: '24AABCR1234E1Z5',
        country: 'India',
        state: 'Gujarat',
        city: 'Vadodara',
        defaultCurrency: 'INR',
        isActive: true,
      })
      .returning();

    const [creatorRole] = await db
      .insert(schema.roles)
      .values({
        code: 'E2E_SO_CREATOR',
        name: 'E2E SO Creator',
        description: 'Creator without approve permission',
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
        'sales_orders.records.amend',
        'sales_orders.delivery_schedules.read',
        'sales_orders.delivery_schedules.manage',
        'sales_orders.documents.read',
        'sales_orders.documents.upload',
        'sales_orders.documents.delete',
      ].map((k) => {
        const permId = permIdByKey.get(k);
        assert.ok(permId, `Unknown permission key ${k}`);
        return { roleId: creatorRole!.id, permissionId: permId };
      }),
    );

    const [approverRole] = await db
      .insert(schema.roles)
      .values({
        code: 'E2E_SO_APPROVER',
        name: 'E2E SO Approver',
        description: 'Approver for SO and Amendments',
        isSystem: false,
        isActive: true,
      })
      .returning();
    await db.insert(schema.rolePermissions).values(
      [
        'crm.customers.read',
        'quotations.records.read',
        'sales_orders.records.read',
        'sales_orders.records.approve',
        'sales_orders.delivery_schedules.read',
        'sales_orders.documents.read',
      ].map((k) => {
        const permId = permIdByKey.get(k);
        assert.ok(permId, `Unknown permission key ${k}`);
        return { roleId: approverRole!.id, permissionId: permId };
      }),
    );

    const [restrictedRole] = await db
      .insert(schema.roles)
      .values({
        code: 'E2E_NO_SO',
        name: 'E2E Restricted Role',
        description: 'No Sales Order permissions',
        isSystem: false,
        isActive: true,
      })
      .returning();
    await db.insert(schema.rolePermissions).values(
      ['crm.customers.read'].map((k) => {
        const permId = permIdByKey.get(k);
        assert.ok(permId, `Unknown permission key ${k}`);
        return { roleId: restrictedRole!.id, permissionId: permId };
      }),
    );

    const [creatorUser] = await db
      .insert(schema.users)
      .values({
        email: 'creator.e2e@rollamo.in',
        passwordHash,
        status: 'ACTIVE',
      })
      .returning();
    const [approverUser] = await db
      .insert(schema.users)
      .values({
        email: 'approver.e2e@rollamo.in',
        passwordHash,
        status: 'ACTIVE',
      })
      .returning();
    const [restrictedUser] = await db
      .insert(schema.users)
      .values({
        email: 'restricted.e2e@rollamo.in',
        passwordHash,
        status: 'ACTIVE',
      })
      .returning();

    await db.insert(schema.userRoles).values([
      { userId: creatorUser!.id, roleId: creatorRole!.id },
      { userId: approverUser!.id, roleId: approverRole!.id },
      { userId: restrictedUser!.id, roleId: restrictedRole!.id },
    ]);

    const [customer] = await db
      .insert(schema.customers)
      .values({
        customerCode: 'CUST-E2E-001',
        name: 'Bharat EV Mobility Pvt. Ltd.',
        legalName: 'Bharat EV Mobility Pvt. Ltd.',
        customerType: 'ACTIVE_CUSTOMER',
        gstin: '24AABCB9999K1Z2',
        billingAddress: 'Plot 12, GIDC Savli',
        billingCity: 'Vadodara',
        billingState: 'Gujarat',
        billingCountry: 'India',
        billingPostalCode: '391775',
        shippingAddress: 'Plot 12, GIDC Savli',
        shippingCity: 'Vadodara',
        shippingState: 'Gujarat',
        shippingCountry: 'India',
        shippingPostalCode: '391775',
        currency: 'INR',
        creditDays: 30,
        isActive: true,
        createdBy: creatorUser!.id,
      })
      .returning();

    const [contact] = await db
      .insert(schema.customerContacts)
      .values({
        customerId: customer!.id,
        name: 'Vikram Desai',
        designation: 'Head of Procurement',
        email: 'vikram@bharatev.in',
        phone: '+91-9898989898',
        isPrimary: true,
        isActive: true,
      })
      .returning();

    const now = new Date();
    const [enquiry] = await db
      .insert(schema.enquiries)
      .values({
        enquiryNumber: 'ENQ-2026-000201',
        customerId: customer!.id,
        contactId: contact!.id,
        subject: 'EV Stator & Rotor Laminations',
        status: 'WON',
        priority: 'HIGH',
        closedAt: now,
        closedByUserId: creatorUser!.id,
        createdBy: creatorUser!.id,
      })
      .returning();

    const [rfq] = await db
      .insert(schema.rfqs)
      .values({
        rfqNumber: 'RFQ-2026-000201',
        enquiryId: enquiry!.id,
        customerId: customer!.id,
        status: 'QUOTED',
        createdBy: creatorUser!.id,
      })
      .returning();

    const [rfqItemFull] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq!.id,
        lineNumber: 1,
        customerPartNumber: 'EV-FULL-01',
        partName: 'Stator Core Full',
        description: 'CRNO M19 full-conversion lamination stack',
        quantity: '50.000',
        uom: 'NOS',
        status: 'QUOTED',
      })
      .returning();
    const [rfqItemPartial] = await db
      .insert(schema.rfqItems)
      .values({
        rfqId: rfq!.id,
        lineNumber: 2,
        customerPartNumber: 'EV-PART-01',
        partName: 'Rotor Stack Partial',
        description: 'CRNO M19 partial-conversion rotor stack',
        quantity: '100.000',
        uom: 'NOS',
        status: 'QUOTED',
      })
      .returning();

    const seedQuote = async (params: {
      quotationNumber: string;
      rfqItem: typeof rfqItemFull;
      unitPrice: string;
      toolingAmount: string;
      poRef: string;
    }) => {
      const idxSeed = params.quotationNumber;
      const [dfm] = await db
        .insert(schema.dfmReviews)
        .values({
          dfmNumber: `DFM-${idxSeed}`,
          rfqId: rfq!.id,
          rfqItemId: params.rfqItem!.id,
          reviewCycleNumber: 1,
          noDrawingWaiverReason: 'E2E Baseline',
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

      const [sheet] = await db
        .insert(schema.costingSheets)
        .values({
          costingNumber: `COST-${idxSeed}`,
          rfqId: rfq!.id,
          rfqItemId: params.rfqItem!.id,
          dfmReviewId: dfm!.id,
          versionNumber: 1,
          status: 'APPROVED',
          pricingMethod: 'MARKUP_ON_COST',
          targetMarginOrMarkupPct: '20.0000',
          baseQuantity: params.rfqItem!.quantity,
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
            noDrawingWaiverReason: 'E2E Baseline',
            targetRevisionId: null,
            revisionCode: null,
            revisionNumber: null,
            drawingType: null,
            documentId: null,
            capturedAt: now.toISOString(),
          },
          totalMfgCostPerUnit: '110.0000',
          recommendedSellingPricePerUnit: params.unitPrice,
          effectiveMarginPct: '20.0000',
          oneTimeToolingTotal: params.toolingAmount,
          oneTimeChargesTotal: '0.0000',
          totalBatchSellingValue: '15000.0000',
          formulaVersion: '1.0.0',
          engineVersion: '2F.1.0',
          calculationHash: crypto.createHash('sha256').update(`cost-${idxSeed}`).digest('hex'),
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

      const calc = calculateQuotation({
        organizationId: org!.id,
        customerId: customer!.id,
        customerNameSnapshot: customer!.name,
        customerGstinSnapshot: customer!.gstin,
        customerStateSnapshot: 'Gujarat',
        customerCountrySnapshot: 'India',
        issuerLegalNameSnapshot: org!.legalName,
        issuerGstinSnapshot: org!.gstin,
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
        lines: [
          {
            lineNumber: 1,
            rfqId: rfq!.id,
            rfqItemId: params.rfqItem!.id,
            costingSheetId: sheet!.id,
            costingQuantityBreakId: null,
            quotedQuantity: params.rfqItem!.quantity,
            unitSellingPrice: params.unitPrice,
            lineDiscountPct: '0.0000',
            hsnSacCode: '85030090',
            gstRatePct: '18.0000',
            taxTreatment: 'TAXABLE',
            oneTimeToolingAmount: params.toolingAmount,
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '82073000',
              gstRatePct: '18.0000',
              discountEligible: false,
            },
            oneTimeChargesAmount: '0.0000',
            oneTimeChargesTax: null,
            costingSnapshot: {
              costingSheetId: sheet!.id,
              costingNumber: sheet!.costingNumber,
              versionNumber: 1,
              customerId: customer!.id,
              rfqId: rfq!.id,
              rfqNumber: rfq!.rfqNumber,
              rfqItemId: params.rfqItem!.id,
              lineNumber: 1,
              customerPartNumber: params.rfqItem!.customerPartNumber,
              partName: params.rfqItem!.partName,
              frozenDescription: params.rfqItem!.description ?? null,
              dfmReviewId: dfm!.id,
              dfmNumber: dfm!.dfmNumber,
              drawingRevisionId: null,
              drawingRevisionCode: 'REV-A',
              isEngineeringValid: true,
              selectedQuantityBreak: null,
              referenceQuantity: params.rfqItem!.quantity,
              unitOfMeasure: 'NOS',
              currencyCode: 'INR',
              exchangeRateToInr: '1.000000',
              unitSellingPrice: params.unitPrice,
              totalReferenceSellingValue: '15000.0000',
              effectiveMarginPct: '20.0000',
              oneTimeToolingTotal: params.toolingAmount,
              oneTimeChargesTotal: '0.0000',
              validityDays: 30,
              paymentTerms: '30 days net',
              deliveryTerms: 'Ex-Works Vadodara',
              leadTimeDays: 30,
              assumptions: null,
              approvedBy: approverUser!.id,
              approvedAt: now,
              calculationHash: sheet!.calculationHash!,
              formulaVersion: '1.0.0',
              engineVersion: '2F.1.0',
            },
          },
        ],
      });

      const [qh] = await db
        .insert(schema.quotationHeaders)
        .values({
          organizationId: org!.id,
          customerId: customer!.id,
          contactId: contact!.id,
          primaryRfqId: rfq!.id,
          quotationNumber: params.quotationNumber,
          revisionNumber: 1,
          displayNumber: `${params.quotationNumber} R01`,
          status: 'DRAFT',
          validityDays: 30,
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          taxRegime: 'GST',
          gstSupplyType: 'INTRA_STATE',
          placeOfSupplyState: 'Gujarat',
          headerDiscountType: 'NONE',
          headerDiscountValue: '0.0000',
          roundingStep: '0.0100',
          customerNameSnapshot: customer!.name,
          customerGstinSnapshot: customer!.gstin,
          customerStateSnapshot: 'Gujarat',
          customerCountrySnapshot: 'India',
          contactNameSnapshot: contact!.name,
          contactEmailSnapshot: contact!.email,
          contactPhoneSnapshot: contact!.phone,
          billingAddressSnapshot: {
            address: 'Plot 12, GIDC Savli',
            city: 'Vadodara',
            state: 'Gujarat',
            country: 'India',
            postalCode: '391775',
          },
          shippingAddressSnapshot: {
            address: 'Plot 12, GIDC Savli',
            city: 'Vadodara',
            state: 'Gujarat',
            country: 'India',
            postalCode: '391775',
          },
          issuerLegalNameSnapshot: org!.legalName,
          issuerGstinSnapshot: org!.gstin,
          issuerStateSnapshot: 'Gujarat',
          issuerCountrySnapshot: 'India',
          issuerAddressSnapshot: {
            address: 'Vadodara Works',
            city: 'Vadodara',
            state: 'Gujarat',
            country: 'India',
            postalCode: '390001',
          },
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

      const cl = calc.lines[0]!;
      const [qi] = await db
        .insert(schema.quotationItems)
        .values({
          quotationId: qh!.id,
          rfqId: rfq!.id,
          rfqItemId: cl.rfqItemId,
          costingSheetId: cl.costingSheetId,
          costingQuantityBreakId: null,
          dfmReviewId: dfm!.id,
          drawingRevisionId: null,
          lineNumber: 1,
          customerPartNumber: params.rfqItem!.customerPartNumber,
          partName: params.rfqItem!.partName,
          frozenDescription: params.rfqItem!.description,
          drawingReference: 'DWG-E2E',
          drawingRevisionCode: 'REV-A',
          uom: 'NOS',
          dfmNumber: dfm!.dfmNumber,
          sourceCostingNumber: sheet!.costingNumber,
          sourceCostingVersion: 1,
          sourceReferenceQty: cl.quotedQuantity,
          sourceCalculationHash: sheet!.calculationHash!,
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
        })
        .returning();

      const toolingComp = cl.components.find((c) => c.componentKind === 'ONE_TIME_TOOLING')!;
      await db.insert(schema.quotationItemCharges).values({
        quotationId: qh!.id,
        quotationItemId: qi!.id,
        chargeOrder: 1,
        chargeCategory: 'TOOLING',
        description: `Tooling Die (${params.quotationNumber})`,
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

      await db
        .update(schema.quotationHeaders)
        .set({ status: 'SUBMITTED_FOR_APPROVAL', submittedAt: now, submittedBy: creatorUser!.id })
        .where(eq(schema.quotationHeaders.id, qh!.id));
      await db
        .update(schema.quotationHeaders)
        .set({ status: 'APPROVED', approvedAt: now, approvedBy: approverUser!.id })
        .where(eq(schema.quotationHeaders.id, qh!.id));
      await db
        .update(schema.quotationHeaders)
        .set({
          status: 'ISSUED',
          issueDate: '2026-06-10',
          validUntil: '2026-07-10',
          issuedAt: now,
          issuedBy: creatorUser!.id,
        })
        .where(eq(schema.quotationHeaders.id, qh!.id));

      const [docRow] = await db
        .insert(schema.documents)
        .values({
          originalFilename: `${params.quotationNumber}_Official.pdf`,
          storageProvider: 'local',
          storageKey: `qt/${crypto.randomUUID()}`,
          mimeType: 'application/pdf',
          fileSizeBytes: 2048,
          sha256Checksum: 'd'.repeat(64),
          uploadedBy: creatorUser!.id,
          isActive: true,
        })
        .returning();

      await db.insert(schema.quotationDocuments).values({
        quotationId: qh!.id,
        documentId: docRow!.id,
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
          customerPoReference: params.poRef,
          customerAcceptanceDate: '2026-06-12',
        })
        .where(eq(schema.quotationHeaders.id, qh!.id));

      return qh!;
    };

    const quoteFull = await seedQuote({
      quotationNumber: 'QT-2026-000201',
      rfqItem: rfqItemFull!,
      unitPrice: '200.0000',
      toolingAmount: '10000.0000',
      poRef: 'BEV-FULL-201',
    });

    const quotePartial = await seedQuote({
      quotationNumber: 'QT-2026-000202',
      rfqItem: rfqItemPartial!,
      unitPrice: '150.0000',
      toolingAmount: '25000.0000',
      poRef: 'BEV-PART-202',
    });

    process.env.NODE_ENV = 'test';
    process.env.PORT = String(apiPort);
    process.env.API_PREFIX = '/api/v1';
    process.env.DATABASE_URL = pgUrl;
    process.env.MIGRATION_DATABASE_URL = pgUrl;
    process.env.DB_SSL_MODE = 'disable';
    process.env.FRONTEND_URL = webOrigin;
    process.env.CORS_ORIGINS = webOrigin;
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
    closeAppPool = closeDatabasePool;
    await documentSequenceService.ensureDefaultsSeeded();

    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(apiPort, '127.0.0.1', resolve));

    const frontendDir = path.resolve('../frontend');
    viteProc = spawn(
      'cmd.exe',
      ['/c', 'npx', 'vite', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
      {
        cwd: frontendDir,
        env: {
          ...process.env,
          VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}/api/v1`,
        },
        stdio: 'pipe',
      },
    );
    await waitForHttpReady(`${webOrigin}/login`, 45_000);

    const puppeteerPath = process.env.PUPPETEER_MODULE_PATH || DEFAULT_PUPPETEER_ESM;
    const chromePath = process.env.CHROME_PATH || DEFAULT_CHROME_PATH;
    const puppeteerMod = (await import(pathToFileURL(puppeteerPath).href)) as { default: any };
    const puppeteer = puppeteerMod.default ?? puppeteerMod;

    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'],
      defaultViewport: { width: 1440, height: 900 },
    });

    const page = await browser.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    const networkIssues: NetworkIssue[] = [];
    let expectingUnauthorizedCheck = false;

    page.on('console', (msg: any) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!expectingUnauthorizedCheck || !text.includes('403')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err: any) => {
      pageErrors.push(String(err));
    });
    page.on('requestfailed', (req: any) => {
      const url = String(req.url());
      if (url.startsWith('chrome-extension://') && req.failure()?.errorText === 'net::ERR_ABORTED') {
        return;
      }
      failedRequests.push(`${req.method()} ${url} (${req.failure()?.errorText ?? 'failed'})`);
    });
    page.on('response', (res: any) => {
      const status = res.status();
      if (status >= 400) {
        networkIssues.push({
          url: res.url(),
          method: res.request().method(),
          status,
          expectedNegative: expectingUnauthorizedCheck && (status === 401 || status === 403),
        });
      }
    });

    // Journey 1 — Customer to accepted quotation
    await loginViaUi(page, webOrigin, 'creator.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/customers/${customer!.id}`, { waitUntil: 'networkidle2' });
    await waitForBodyText(page, 'Bharat EV Mobility Pvt. Ltd.');
    await clickButtonByText(page, 'Related Commercial');
    await waitForBodyText(page, 'QT-2026-000201 R01');
    await waitForBodyText(page, 'ACCEPTED');
    await clickButtonByText(page, 'QT-2026-000201 R01');
    await waitForBodyText(page, 'Convert to Sales Order');
    await clickButtonByText(page, 'Line Items');
    await waitForBodyText(page, 'EV-FULL-01');
    await waitForBodyText(page, '50.000');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-customer-to-accepted-quotation.png') });
    console.log('PASS Journey 1 — Customer to accepted quotation');

    // Journey 2 — Full conversion
    await clickButtonByText(page, 'Convert to Sales Order');
    await waitForBodyText(page, 'Step 2');
    await waitForBodyText(page, 'EV-FULL-01');
    await setInputByLabel(page, 'Customer PO Number', 'PO-E2E-FULL-201');
    await setInputByLabel(page, 'Customer PO Date', '2026-06-12');
    await clickButtonByText(page, 'Create Draft Sales Order');
    await page.waitForFunction(
      () => /\/sales-orders\/[0-9a-f-]{36}$/.test(window.location.pathname),
      { timeout: 15_000 },
    );
    await waitForBodyText(page, 'QT-2026-000201 R01');
    await clickButtonByText(page, 'Items & Commercial');
    await waitForBodyText(page, '50.000');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-full-conversion-sales-order.png') });
    console.log('PASS Journey 2 — Full conversion');

    // Journey 3 — Partial conversion (#1 = 60.000, #2 = 40.000)
    await page.goto(`${webOrigin}/sales-orders/new?quotationId=${quotePartial.id}`, {
      waitUntil: 'networkidle2',
    });
    await waitForBodyText(page, 'EV-PART-01');
    await setInputValue(page, 'input[aria-label="Order Qty Line 1"]', '60.000');
    await setInputByLabel(page, 'Customer PO Number', 'PO-E2E-PART-A');
    await setInputByLabel(page, 'Customer PO Date', '2026-06-12');
    await clickButtonByText(page, 'Create Draft Sales Order');
    await page.waitForFunction(
      () => /\/sales-orders\/[0-9a-f-]{36}$/.test(window.location.pathname),
      { timeout: 15_000 },
    );
    const soPartial1Id = page.url().split('/').pop()!;
    await clickButtonByText(page, 'Items & Commercial');
    await waitForBodyText(page, '60.000');

    await page.goto(`${webOrigin}/sales-orders/new?quotationId=${quotePartial.id}`, {
      waitUntil: 'networkidle2',
    });
    await waitForBodyText(page, 'Remaining: 40.000');
    await waitForBodyText(page, 'Already billed on active SO');
    await setInputByLabel(page, 'Customer PO Number', 'PO-E2E-PART-B');
    await setInputByLabel(page, 'Customer PO Date', '2026-06-13');
    await clickButtonByText(page, 'Create Draft Sales Order');
    await page.waitForFunction(
      (firstId: string) => {
        const match = window.location.pathname.match(/\/sales-orders\/([0-9a-f-]{36})$/);
        return Boolean(match && match[1] !== firstId);
      },
      { timeout: 15_000 },
      soPartial1Id,
    );
    await clickButtonByText(page, 'Items & Commercial');
    await waitForBodyText(page, '40.000');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-partial-conversion-second-so.png') });
    console.log('PASS Journey 3 — Partial conversion');

    // Journey 4 — Sales Order confirmation (Upload Customer PO -> Submit -> Approver Approve -> Creator Confirm + PDF)
    await page.goto(`${webOrigin}/sales-orders/${soPartial1Id}`, { waitUntil: 'networkidle2' });
    await waitForBodyText(page, 'Customer PO & Documents');
    await clickButtonByText(page, 'Customer PO & Documents');
    const fileInput = await page.waitForSelector('#so-doc-upload-input', { timeout: 15_000 });
    await fileInput.uploadFile(poPdfPath);
    await setInputByLabel(page, 'Remarks', 'Signed Customer PO E2E');
    await clickButtonByText(page, 'Upload Document');
    await waitForBodyText(page, 'bev-customer-po-e2e.pdf');

    await clickButtonByText(page, 'Submit for Approval', true);
    await waitForBodyText(page, 'Submit Sales Order for Approval');
    await page.waitForSelector('[role="dialog"] form button[type="submit"]', { visible: true, timeout: 10_000 });
    await page.click('[role="dialog"] form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 15_000 });
    await waitForBodyText(page, 'Awaiting Internal Approval');

    await signOutViaUi(page, webOrigin);
    await loginViaUi(page, webOrigin, 'approver.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/sales-orders/${soPartial1Id}`, { waitUntil: 'networkidle2' });
    await clickButtonByText(page, 'Approve Order', true);
    await waitForBodyText(page, 'Approve Sales Order');
    await page.waitForSelector('[role="dialog"] form button[type="submit"]', { visible: true, timeout: 10_000 });
    await page.click('[role="dialog"] form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 15_000 });
    await waitForBodyText(page, 'Approved — Ready to Confirm');

    await signOutViaUi(page, webOrigin);
    await loginViaUi(page, webOrigin, 'creator.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/sales-orders/${soPartial1Id}`, { waitUntil: 'networkidle2' });
    await clickButtonByText(page, 'Confirm Sales Order', true);
    await waitForBodyText(page, 'Confirm Sales Order & Issue Official PDF');
    await page.waitForSelector('[role="dialog"] form button[type="submit"]', { visible: true, timeout: 10_000 });
    await page.click('[role="dialog"] form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 15_000 });
    await clickButtonByText(page, 'Customer PO & Documents');
    await waitForBodyText(page, 'Official Confirmation Copy');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-sales-order-confirmed-pdf.png') });
    console.log('PASS Journey 4 — Sales Order confirmation');

    // Journey 5 — Delivery schedules (Lot 1 = 25.000, Lot 2 = 30.000 -> 55.000 scheduled)
    await clickButtonByText(page, 'Delivery Schedules');
    await clickButtonByText(page, 'Manage Schedules');
    await clickButtonByText(page, 'Add Schedule Lot');
    await clickButtonByText(page, 'Add Schedule Lot');
    await setInputValue(page, 'input[aria-label="Schedule #1 Quantity"]', '25.000');
    await setInputValue(page, 'input[aria-label="Schedule #1 Requested Date"]', '2026-07-10');
    await setInputValue(page, 'input[aria-label="Schedule #2 Quantity"]', '30.000');
    await setInputValue(page, 'input[aria-label="Schedule #2 Requested Date"]', '2026-07-20');
    await clickButtonByText(page, 'Save Schedules');
    await waitForBodyText(page, '55.000 / 5.000');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-delivery-schedules.png') });
    console.log('PASS Journey 5 — Delivery schedules');

    // Journey 6 — Amendments and revisions (60.000 -> 55.000, R01 -> R02 preserved)
    await clickButtonByText(page, 'Amendments');
    await clickButtonByText(page, 'Request Amendment');
    await setInputByLabel(page, 'Amendment Reason (Required, min 5 chars)', 'Customer reduced lot size to 55 NOS');
    await setInputValue(page, 'input[aria-label="Amend Line 1 Quantity"]', '55.000');
    await clickButtonByText(page, 'Submit Amendment Proposal');
    await waitForBodyText(page, 'R01 → R02');

    await signOutViaUi(page, webOrigin);
    await loginViaUi(page, webOrigin, 'approver.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/sales-orders/${soPartial1Id}`, { waitUntil: 'networkidle2' });
    await clickButtonByText(page, 'Amendments');
    await clickButtonByText(page, 'Approve Amendment');
    await waitForBodyText(page, 'Approve Amendment R02');
    await page.waitForSelector('[role="dialog"] form button[type="submit"]', { visible: true, timeout: 10_000 });
    await page.click('[role="dialog"] form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 15_000 });
    await waitForBodyText(page, 'Rev R02');

    await clickButtonByText(page, 'Revisions & History');
    await waitForBodyText(page, 'R01');
    await waitForBodyText(page, 'R02');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-amendment-revision-r01-r02.png') });
    console.log('PASS Journey 6 — Amendments and revisions');

    // Journey 7 — Documents preview/download & Unauthorized access blocked
    await clickButtonByText(page, 'Customer PO & Documents');
    await clickButtonByText(page, 'Preview Official PDF');
    await waitForBodyText(page, 'Official Sales Order PDF Preview');
    const previewIframeSrc = await page.evaluate(() => {
      const iframe = document.querySelector(
        'iframe[title="Sales Order PDF Preview"]',
      ) as HTMLIFrameElement | null;
      return iframe?.getAttribute('src') ?? '';
    });
    assert.ok(previewIframeSrc.startsWith('blob:'), `Expected blob URL preview, got ${previewIframeSrc}`);
    await clickButtonByText(page, 'Close', true);

    const downloadResponsePromise = page.waitForResponse(
      (res: any) =>
        res.request().method() === 'GET' &&
        res.url().includes('/documents/') &&
        res.url().includes('/download'),
      { timeout: 15_000 },
    );
    await clickButtonByText(page, 'Download', true);
    const dlResponse = await downloadResponsePromise;
    assert.equal(dlResponse.status(), 200);

    await signOutViaUi(page, webOrigin);
    await loginViaUi(page, webOrigin, 'restricted.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/sales-orders/${soPartial1Id}`, { waitUntil: 'networkidle2' });
    await waitForBodyText(page, 'Access Denied');

    const restrictedLoginRes = await fetch(`http://127.0.0.1:${apiPort}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: webOrigin },
      body: JSON.stringify({ email: 'restricted.e2e@rollamo.in', password: TEST_PASSWORD }),
    });
    assert.equal(restrictedLoginRes.status, 200);
    const restrictedLoginJson = (await restrictedLoginRes.json()) as {
      data: { accessToken: string };
    };
    const restrictedHeaders = {
      Authorization: `Bearer ${restrictedLoginJson.data.accessToken}`,
      Origin: webOrigin,
    };
    const forbiddenDetail = await fetch(
      `http://127.0.0.1:${apiPort}/api/v1/sales-orders/${soPartial1Id}`,
      { headers: restrictedHeaders },
    );
    const forbiddenList = await fetch(`http://127.0.0.1:${apiPort}/api/v1/sales-orders`, {
      headers: restrictedHeaders,
    });
    assert.equal(forbiddenDetail.status, 403);
    assert.equal(forbiddenList.status, 403);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-unauthorized-access-blocked.png') });
    console.log('PASS Journey 7 — Documents & Unauthorized rejection');

    // Journey 8 — Customer integration
    await signOutViaUi(page, webOrigin);
    await loginViaUi(page, webOrigin, 'creator.e2e@rollamo.in', TEST_PASSWORD);
    await page.goto(`${webOrigin}/customers/${customer!.id}`, { waitUntil: 'networkidle2' });
    await clickButtonByText(page, 'Related Commercial');
    await waitForBodyText(page, 'Sales Orders (3)');
    await waitForBodyText(page, 'Open Sales Order');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-customer-related-sales-orders.png') });
    console.log('PASS Journey 8 — Customer integration');

    const unexpectedHttpErrors = networkIssues.filter((n) => !n.expectedNegative);
    console.log(
      JSON.stringify(
        {
          journeysPassed: 8,
          journeysFailed: 0,
          consoleErrors,
          pageErrors,
          failedRequests,
          unexpectedHttpErrors,
          expectedNegativeChecksCount: networkIssues.filter((n) => n.expectedNegative).length,
          screenshotsDir: SCREENSHOT_DIR,
        },
        null,
        2,
      ),
    );

    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(failedRequests.length, 0, `Failed requests: ${failedRequests.join('; ')}`);
    assert.equal(
      unexpectedHttpErrors.length,
      0,
      `Unexpected HTTP >=400 errors: ${JSON.stringify(unexpectedHttpErrors)}`,
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (viteProc && viteProc.pid) {
      try {
        execFileSync('taskkill', ['/PID', String(viteProc.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        viteProc.kill('SIGKILL');
      }
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (closeAppPool) {
      await closeAppPool().catch(() => {});
    }
    if (pool) {
      await pool.end().catch(() => {});
    }
    try {
      execFileSync('pg_ctl', ['-D', pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
    } catch {
      // ignore
    }
    await fs.rm(baseTempDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(storageRoot, { recursive: true, force: true }).catch(() => {});
  }
}

void run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('BROWSER E2E FAILED:', err);
    process.exit(1);
  });
