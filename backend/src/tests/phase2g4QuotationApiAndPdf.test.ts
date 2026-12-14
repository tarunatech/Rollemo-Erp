import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createApp } from '../app.js';
import type { DatabaseTransaction } from '../database/index.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import type {
  QuotationCostingSourceSnapshot,
  QuotationItemCostingSelection,
} from '../modules/costing/index.js';
import { createDocumentService } from '../modules/documents/document.service.js';
import type { DocumentRepositoryContract } from '../modules/documents/document.repository.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';
import type { OrganizationRecord } from '../modules/organization/organization.repository.js';
import {
  QuotationPdfService,
  QuotationService,
  calculateQuotation,
  createQuotationController,
  createQuotationRoutes,
  type AppendQuotationStatusHistoryInput,
  type AttachExistingOfficialPdfRepoInput,
  type CreateAndAttachQuotationDocumentRepoInput,
  type CreateQuotationHeaderRepoInput,
  type CreateQuotationItemChargeRepoInput,
  type CreateQuotationItemRepoInput,
  type CreateQuotationTermRepoInput,
  type QuotationContactRecord,
  type QuotationCustomerRecord,
  type QuotationDetailRecord,
  type QuotationDocumentRecord,
  type QuotationDocumentStoredRecord,
  type QuotationHeaderRecord,
  type QuotationItemChargeRecord,
  type QuotationItemRecord,
  type QuotationRepositoryContract,
  type QuotationStatusHistoryRecord,
  type QuotationTermRecord,
  type UpdateQuotationHeaderPatch,
} from '../modules/quotations/index.js';
import type { RfqItemRecord, RfqRecord } from '../modules/rfqs/rfq.repository.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

const ORG_ID = '11111111-1111-4111-8111-111111111001';
const OTHER_ORG_ID = '11111111-1111-4111-8111-111111111099';
const CUST_A_ID = '22222222-2222-4222-8222-222222222001';
const CONTACT_A_ID = '22222222-3333-4333-8333-222222222001';
const RFQ_1_ID = '33333333-3333-4333-8333-333333333001';
const ITEM_1_ID = '44444444-4444-4444-8444-444444444001';
const ITEM_2_ID = '44444444-4444-4444-8444-444444444002';
const SHEET_1_ID = '55555555-5555-4555-8555-555555555001';
const SHEET_2_ID = '55555555-5555-4555-8555-555555555002';
const QB_1_ID = '66666666-6666-4666-8666-666666666001';
const QB_2_ID = '66666666-6666-4666-8666-666666666002';
const DFM_1_ID = '77777777-7777-4777-8777-777777777001';
const DFM_2_ID = '77777777-7777-4777-8777-777777777002';
const REV_1_ID = '88888888-8888-4888-8888-888888888001';
const UNKNOWN_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const CREATOR_USER_ID = '99999999-9999-4999-8999-999999999001';
const APPROVER_USER_ID = '99999999-9999-4999-8999-999999999002';
const READONLY_USER_ID = '99999999-9999-4999-8999-999999999003';

const SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TEST_ORIGIN = 'http://localhost:5173';
const TEST_CSRF_SECRET = 'phase2g4-quotation-test-csrf-secret-key-0123456789';

const tempDirs: string[] = [];
const openServers: http.Server[] = [];

after(async () => {
  await Promise.all(
    openServers.map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        }),
    ),
  );
  await Promise.all(
    tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => {})),
  );
});

async function extractPdfTextAndPageCount(pdfBuffer: Buffer): Promise<{
  pageCount: number;
  pages: string[];
  fullText: string;
}> {
  const loadingTask = getDocument({
    data: new Uint8Array(pdfBuffer),
    verbosity: 0,
  });
  const pdfDoc = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      const pageStr = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pages.push(pageStr);
    }
    return {
      pageCount: pdfDoc.numPages,
      pages,
      fullText: pages.join('\n'),
    };
  } finally {
    await loadingTask.destroy();
  }
}

async function httpRequest(
  server: http.Server,
  method: string,
  reqPath: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{
  status: number;
  headers: Headers;
  buffer: Buffer;
  json: <T = Record<string, unknown>>() => T;
}> {
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = `http://127.0.0.1:${addr.port}${reqPath}`;
  const reqHeaders: Record<string, string> = { ...(options.headers ?? {}) };
  let bodyPayload: string | undefined;
  if (options.body !== undefined) {
    bodyPayload = JSON.stringify(options.body);
    if (!reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
  }
  const resp = await fetch(url, {
    method,
    headers: reqHeaders,
    body: bodyPayload,
  });
  const arrBuf = await resp.arrayBuffer();
  const buffer = Buffer.from(arrBuf);
  return {
    status: resp.status,
    headers: resp.headers,
    buffer,
    json: <T = Record<string, unknown>>() => JSON.parse(buffer.toString('utf8')) as T,
  };
}

class Phase2G4Harness {
  org: OrganizationRecord = {
    id: ORG_ID,
    name: 'Rollamo Engineering',
    legalName: 'Rollamo Die & Tool Pvt. Ltd.',
    code: 'ROLLAMO-ENG',
    gstin: '24AABCR1234E1Z5',
    registeredAddress: 'Plot 45, GIDC Makarpura',
    country: 'India',
    state: 'Gujarat',
    city: 'Vadodara',
    contactEmail: 'sales@rollamo.in',
    contactNumber: '+91-265-2630000',
    website: 'https://rollamo.in',
    defaultCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  users = new Map<string, AuthenticatedUser>([
    [
      CREATOR_USER_ID,
      {
        id: CREATOR_USER_ID,
        email: 'sales@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r1', code: 'SALES_ENGINEER', name: 'Sales Engineer' }],
        permissions: [
          'quotations.records.read',
          'quotations.records.create',
          'quotations.records.update',
          'quotations.records.submit',
          'quotations.records.issue',
          'quotations.records.send',
          'quotations.records.accept',
          'quotations.records.revise',
          'quotations.records.cancel',
        ],
      },
    ],
    [
      APPROVER_USER_ID,
      {
        id: APPROVER_USER_ID,
        email: 'director@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r2', code: 'SALES_DIRECTOR', name: 'Sales Director' }],
        permissions: [
          'quotations.records.read',
          'quotations.records.approve',
          'quotations.records.issue',
        ],
      },
    ],
    [
      READONLY_USER_ID,
      {
        id: READONLY_USER_ID,
        email: 'viewer@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r3', code: 'EMPLOYEE', name: 'Viewer' }],
        permissions: ['quotations.records.read'],
      },
    ],
  ]);

  customers = new Map<string, QuotationCustomerRecord>([
    [
      CUST_A_ID,
      {
        id: CUST_A_ID,
        customerCode: 'CUST-001',
        name: 'Acme Motors India Pvt. Ltd.',
        legalName: 'Acme Motors India Pvt. Ltd.',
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
        isActive: true,
      },
    ],
  ]);

  contacts = new Map<string, QuotationContactRecord>([
    [
      CONTACT_A_ID,
      {
        id: CONTACT_A_ID,
        customerId: CUST_A_ID,
        name: 'Rajesh Patel',
        email: 'rajesh@acmemotors.in',
        phone: '+91-9898011223',
        isActive: true,
      },
    ],
  ]);

  rfqs = new Map<string, RfqRecord>([
    [
      RFQ_1_ID,
      {
        id: RFQ_1_ID,
        rfqNumber: 'RFQ-2026-0001',
        customerRfqRef: 'CR-88',
        customerId: CUST_A_ID,
        enquiryId: null,
        contactId: CONTACT_A_ID,
        rfqDate: new Date('2026-01-02T00:00:00.000Z'),
        submissionDeadline: null,
        status: 'COSTING_READY',
        assignedToUserId: CREATOR_USER_ID,
        commercialTerms: null,
        deliveryExpectations: null,
        currency: 'INR',
        createdBy: CREATOR_USER_ID,
        updatedBy: CREATOR_USER_ID,
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ],
  ]);

  rfqItems = new Map<string, RfqItemRecord>([
    [
      ITEM_1_ID,
      {
        id: ITEM_1_ID,
        rfqId: RFQ_1_ID,
        lineNumber: 1,
        customerPartNumber: 'ACM-BRK-01',
        partName: 'Precision Brake Bracket',
        description: 'CNC machined aluminum bracket',
        materialSpec: 'AL6061-T6',
        quantity: '100.000',
        uom: 'NOS',
        targetPrice: '500.0000',
        toolingType: 'Progressive Die',
        technicalNotes: null,
        status: 'COSTED',
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ],
    [
      ITEM_2_ID,
      {
        id: ITEM_2_ID,
        rfqId: RFQ_1_ID,
        lineNumber: 2,
        customerPartNumber: 'ACM-HSG-02',
        partName: 'Die Cast Housing Cover',
        description: 'High pressure die cast cover with CNC finish',
        materialSpec: 'ADC12',
        quantity: '50.000',
        uom: 'NOS',
        targetPrice: '850.0000',
        toolingType: 'HPDC Die',
        technicalNotes: null,
        status: 'COSTED',
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ],
  ]);

  snapshots = new Map<string, QuotationCostingSourceSnapshot>([
    [
      ITEM_1_ID,
      {
        costingSheetId: SHEET_1_ID,
        costingNumber: 'CST-2026-0001',
        versionNumber: 1,
        customerId: CUST_A_ID,
        rfqId: RFQ_1_ID,
        rfqNumber: 'RFQ-2026-0001',
        rfqItemId: ITEM_1_ID,
        lineNumber: 1,
        customerPartNumber: 'ACM-BRK-01',
        partName: 'Precision Brake Bracket',
        frozenDescription: 'CNC machined aluminum bracket per Rev B tolerance stack',
        dfmReviewId: DFM_1_ID,
        dfmNumber: 'DFM-2026-0001',
        drawingRevisionId: REV_1_ID,
        drawingRevisionCode: 'REV-B',
        isEngineeringValid: true,
        selectedQuantityBreak: {
          id: QB_1_ID,
          tierOrder: 1,
          minQty: '100.000',
          maxQty: '249.000',
          referenceQty: '100.000',
          isPrimaryRfqTier: true,
          sellingPricePerUnit: '520.0000',
          effectiveMarginPct: '26.9200',
          totalTierReferenceValue: '52000.0000',
        },
        referenceQuantity: '100.000',
        unitOfMeasure: 'NOS',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        unitSellingPrice: '520.0000',
        totalReferenceSellingValue: '52000.0000',
        effectiveMarginPct: '26.9200',
        oneTimeToolingTotal: '15000.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: '50% Advance',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 28,
        assumptions: null,
        approvedBy: APPROVER_USER_ID,
        approvedAt: new Date('2026-01-05T10:00:00.000Z'),
        calculationHash: 'a'.repeat(64),
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    ],
    [
      ITEM_2_ID,
      {
        costingSheetId: SHEET_2_ID,
        costingNumber: 'CST-2026-0002',
        versionNumber: 1,
        customerId: CUST_A_ID,
        rfqId: RFQ_1_ID,
        rfqNumber: 'RFQ-2026-0001',
        rfqItemId: ITEM_2_ID,
        lineNumber: 2,
        customerPartNumber: 'ACM-HSG-02',
        partName: 'Die Cast Housing Cover',
        frozenDescription: 'High pressure die cast cover with leak test',
        dfmReviewId: DFM_2_ID,
        dfmNumber: 'DFM-2026-0002',
        drawingRevisionId: null,
        drawingRevisionCode: null,
        isEngineeringValid: true,
        selectedQuantityBreak: {
          id: QB_2_ID,
          tierOrder: 1,
          minQty: '50.000',
          maxQty: '199.000',
          referenceQty: '50.000',
          isPrimaryRfqTier: true,
          sellingPricePerUnit: '900.0000',
          effectiveMarginPct: '22.2200',
          totalTierReferenceValue: '45000.0000',
        },
        referenceQuantity: '50.000',
        unitOfMeasure: 'NOS',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        unitSellingPrice: '900.0000',
        totalReferenceSellingValue: '45000.0000',
        effectiveMarginPct: '22.2200',
        oneTimeToolingTotal: '0.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: '30 Days Net',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 21,
        assumptions: null,
        approvedBy: APPROVER_USER_ID,
        approvedAt: new Date('2026-01-05T10:00:00.000Z'),
        calculationHash: 'b'.repeat(64),
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    ],
  ]);

  headers = new Map<string, QuotationHeaderRecord>();
  items = new Map<string, QuotationItemRecord>();
  charges = new Map<string, QuotationItemChargeRecord>();
  terms = new Map<string, QuotationTermRecord>();
  history: QuotationStatusHistoryRecord[] = [];
  docs: QuotationDocumentRecord[] = [];
  storedDocs = new Map<string, QuotationDocumentStoredRecord>();
  audits: Array<{ action: string; actorUserId?: string | null; entityId?: string | null; metadata?: Record<string, unknown> }> = [];
  sequenceCounter = 0;
  currentTime = new Date('2026-03-01T10:00:00.000Z');
  injectFailureAt: null | 'appendStatusHistory' | 'audit' | 'duplicateOfficialDoc' = null;
  blockSharedDownloadLock = false;

  readonly storageRoot: string;
  readonly storage: LocalStorageProvider;

  constructor() {
    this.storageRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2g4-test-'));
    tempDirs.push(this.storageRoot);
    this.storage = new LocalStorageProvider({
      storageRoot: this.storageRoot,
      nodeEnv: 'test',
      skipRootPolicyValidation: true,
    });
  }

  private snapshotState() {
    return {
      headers: new Map(structuredClone([...this.headers.entries()])),
      items: new Map(structuredClone([...this.items.entries()])),
      charges: new Map(structuredClone([...this.charges.entries()])),
      terms: new Map(structuredClone([...this.terms.entries()])),
      history: structuredClone(this.history),
      docs: structuredClone(this.docs),
      storedDocs: new Map(structuredClone([...this.storedDocs.entries()])),
      audits: structuredClone(this.audits),
      sequenceCounter: this.sequenceCounter,
    };
  }

  private restoreState(s: ReturnType<Phase2G4Harness['snapshotState']>) {
    this.headers = s.headers;
    this.items = s.items;
    this.charges = s.charges;
    this.terms = s.terms;
    this.history = s.history;
    this.docs = s.docs;
    this.storedDocs = s.storedDocs;
    this.audits = s.audits;
    this.sequenceCounter = s.sequenceCounter;
  }

  createService(options: { allowSelfApproval?: boolean } = {}): QuotationService {
    const self = this;

    const repo: QuotationRepositoryContract = {
      async findAuthorizedUserById(userId) {
        const u = self.users.get(userId);
        return u ? structuredClone(u) : null;
      },
      async findOrganizationForShare() {
        return structuredClone(self.org);
      },
      async findOrganizationForRead() {
        return structuredClone(self.org);
      },
      async findCustomerForShare(customerId) {
        const c = self.customers.get(customerId);
        return c ? structuredClone(c) : null;
      },
      async findContactForShare(customerId, contactId) {
        const c = self.contacts.get(contactId);
        return c && c.customerId === customerId ? structuredClone(c) : null;
      },
      async readRfqIdsForItems(sortedItemIds) {
        return sortedItemIds
          .map((id) => self.rfqItems.get(id))
          .filter((r): r is RfqItemRecord => Boolean(r))
          .map((r) => ({ rfqItemId: r.id, rfqId: r.rfqId }));
      },
      async lockRfqsByIdsForShare(sortedRfqIds) {
        return sortedRfqIds
          .map((id) => self.rfqs.get(id))
          .filter((r): r is RfqRecord => Boolean(r))
          .map((r) => structuredClone(r));
      },
      async lockRfqItemsByIdsForUpdate(sortedItemIds) {
        return sortedItemIds
          .map((id) => self.rfqItems.get(id))
          .filter((r): r is RfqItemRecord => Boolean(r))
          .map((r) => structuredClone(r));
      },
      async findScopeHint(quotationId) {
        const h = self.headers.get(quotationId);
        if (!h) return null;
        return {
          id: h.id,
          organizationId: h.organizationId,
          quotationNumber: h.quotationNumber,
          revisionNumber: h.revisionNumber,
          customerId: h.customerId,
          contactId: h.contactId,
          primaryRfqId: h.primaryRfqId,
          status: h.status,
          itemRefs: [...self.items.values()]
            .filter((it) => it.quotationId === quotationId)
            .map((it) => ({
              id: it.id,
              rfqId: it.rfqId,
              rfqItemId: it.rfqItemId,
              costingSheetId: it.costingSheetId,
              costingQuantityBreakId: it.costingQuantityBreakId,
            })),
        };
      },
      async lockHeaderByIdForUpdate(quotationId) {
        const h = self.headers.get(quotationId);
        return h ? structuredClone(h) : null;
      },
      async lockHeadersByNumberForUpdate(quotationNumber) {
        return [...self.headers.values()]
          .filter((h) => h.quotationNumber === quotationNumber)
          .sort((a, b) => a.revisionNumber - b.revisionNumber)
          .map((h) => structuredClone(h));
      },
      async findMaxRevisionNumber(quotationNumber) {
        return [...self.headers.values()]
          .filter((h) => h.quotationNumber === quotationNumber)
          .reduce((acc, h) => Math.max(acc, h.revisionNumber), 0);
      },
      async findDocumentByIdForShare(documentId) {
        const sd = self.storedDocs.get(documentId);
        return sd
          ? {
              id: sd.documentId,
              fileName: sd.fileName,
              mimeType: sd.mimeType,
              deletedAt: sd.deletedAt,
            }
          : null;
      },
      async createHeader(input: CreateQuotationHeaderRepoInput) {
        const now = new Date(self.currentTime);
        const header: QuotationHeaderRecord = {
          ...input,
          id: crypto.randomUUID(),
          issueDate: input.issueDate ?? null,
          validUntil: input.validUntil ?? null,
          submittedBy: null,
          submittedAt: null,
          approvedBy: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: null,
          issuedBy: null,
          issuedAt: null,
          sentBy: null,
          sentAt: null,
          sentRecipientEmail: null,
          sentRemarks: null,
          acceptedBy: null,
          acceptedAt: null,
          customerPoReference: null,
          customerAcceptanceDate: null,
          acceptanceRemarks: null,
          cancelledBy: null,
          cancelledAt: null,
          cancellationReason: null,
          expiredAt: null,
          supersededBy: null,
          supersededAt: null,
          revisionReason: input.revisionReason ?? null,
          internalNotes: input.internalNotes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        self.headers.set(header.id, header);
        return structuredClone(header);
      },
      async createItems(inputs: ReadonlyArray<CreateQuotationItemRepoInput>) {
        const now = new Date(self.currentTime);
        return inputs.map((inp) => {
          const item: QuotationItemRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
            charges: [],
          };
          self.items.set(item.id, item);
          return structuredClone(item);
        });
      },
      async createItemCharges(inputs: ReadonlyArray<CreateQuotationItemChargeRepoInput>) {
        const now = new Date(self.currentTime);
        return inputs.map((inp) => {
          const charge: QuotationItemChargeRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
          };
          self.charges.set(charge.id, charge);
          return structuredClone(charge);
        });
      },
      async createTerms(inputs: ReadonlyArray<CreateQuotationTermRepoInput>) {
        const now = new Date(self.currentTime);
        return inputs.map((inp) => {
          const term: QuotationTermRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
          };
          self.terms.set(term.id, term);
          return structuredClone(term);
        });
      },
      async deleteItemsAndTermsForDraft(quotationId) {
        for (const [id, c] of self.charges.entries()) {
          if (c.quotationId === quotationId) self.charges.delete(id);
        }
        for (const [id, i] of self.items.entries()) {
          if (i.quotationId === quotationId) self.items.delete(id);
        }
        for (const [id, t] of self.terms.entries()) {
          if (t.quotationId === quotationId) self.terms.delete(id);
        }
      },
      async updateDraftHeader(quotationId, patch: UpdateQuotationHeaderPatch) {
        const cur = self.headers.get(quotationId);
        if (!cur || cur.status !== 'DRAFT') {
          throw ApiError.conflict('Quotation is no longer DRAFT');
        }
        const updated: QuotationHeaderRecord = {
          ...cur,
          ...patch,
          updatedAt: new Date(self.currentTime),
        };
        self.headers.set(quotationId, updated);
        return structuredClone(updated);
      },
      async transitionHeaderStatus(quotationId, expectedFromStatuses, patch) {
        const cur = self.headers.get(quotationId);
        if (!cur || !expectedFromStatuses.includes(cur.status)) {
          throw ApiError.conflict('Quotation status transition conflict');
        }
        const updated: QuotationHeaderRecord = {
          ...cur,
          ...patch,
          updatedAt: new Date(self.currentTime),
        };
        self.headers.set(quotationId, updated);
        return structuredClone(updated);
      },
      async appendStatusHistory(input: AppendQuotationStatusHistoryInput) {
        if (self.injectFailureAt === 'appendStatusHistory') {
          throw new Error('Simulated DB error in appendStatusHistory');
        }
        const row: QuotationStatusHistoryRecord = {
          id: crypto.randomUUID(),
          quotationId: input.quotationId,
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          actorUserId: input.actorUserId,
          reason: input.reason ?? null,
          remarks: input.remarks ?? null,
          metadataJson: input.metadataJson ?? null,
          calculationHash: input.calculationHash ?? null,
          createdAt: new Date(self.currentTime.getTime() + self.history.length),
        };
        self.history.push(row);
        return structuredClone(row);
      },
      async findById(quotationId) {
        const h = self.headers.get(quotationId);
        if (!h) return null;
        return {
          header: structuredClone(h),
          items: [...self.items.values()]
            .filter((i) => i.quotationId === quotationId)
            .sort((a, b) => a.lineNumber - b.lineNumber)
            .map((item) => ({
              ...structuredClone(item),
              charges: [...self.charges.values()]
                .filter((c) => c.quotationItemId === item.id)
                .sort((a, b) => a.chargeOrder - b.chargeOrder)
                .map((c) => structuredClone(c)),
            })),
          terms: [...self.terms.values()]
            .filter((t) => t.quotationId === quotationId)
            .sort((a, b) => a.clauseOrder - b.clauseOrder)
            .map((t) => structuredClone(t)),
          statusHistory: self.history
            .filter((hi) => hi.quotationId === quotationId)
            .map((hi) => structuredClone(hi)),
          documents: self.docs
            .filter((d) => d.quotationId === quotationId)
            .map((d) => structuredClone(d)),
          revisions: [...self.headers.values()]
            .filter((r) => r.quotationNumber === h.quotationNumber)
            .sort((a, b) => a.revisionNumber - b.revisionNumber)
            .map((r) => ({
              id: r.id,
              quotationNumber: r.quotationNumber,
              revisionNumber: r.revisionNumber,
              displayNumber: r.displayNumber,
              status: r.status,
              supersedesQuotationId: r.supersedesQuotationId,
              supersededBy: r.supersededBy,
              supersededAt: r.supersededAt,
              currencyCode: r.currencyCode,
              grandTotal: r.grandTotal,
              issuedAt: r.issuedAt,
              acceptedAt: r.acceptedAt,
              createdAt: r.createdAt,
            })),
        };
      },
      async list(filters) {
        const all = [...self.headers.values()].filter((h) => {
          if (filters.organizationId && h.organizationId !== filters.organizationId) return false;
          if (filters.customerId && h.customerId !== filters.customerId) return false;
          if (filters.status && h.status !== filters.status) return false;
          if (filters.search) {
            const s = filters.search.toLowerCase();
            if (
              !h.displayNumber.toLowerCase().includes(s) &&
              !h.customerNameSnapshot.toLowerCase().includes(s)
            ) {
              return false;
            }
          }
          return true;
        });
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        const sliced = all.slice((page - 1) * limit, page * limit);
        return {
          items: sliced.map((h) => ({
            id: h.id,
            quotationNumber: h.quotationNumber,
            revisionNumber: h.revisionNumber,
            displayNumber: h.displayNumber,
            status: h.status,
            customerId: h.customerId,
            customerNameSnapshot: h.customerNameSnapshot,
            primaryRfqId: h.primaryRfqId,
            currencyCode: h.currencyCode,
            taxRegime: h.taxRegime,
            taxableSubtotal: h.taxableSubtotal,
            taxTotal: h.taxTotal,
            grandTotal: h.grandTotal,
            issueDate: h.issueDate,
            validUntil: h.validUntil,
            createdBy: h.createdBy,
            createdAt: h.createdAt,
            updatedAt: h.updatedAt,
          })),
          meta: { page, limit, total: all.length, totalPages: Math.max(1, Math.ceil(all.length / limit)) },
        };
      },
      async listRevisions(quotationNumber) {
        return [...self.headers.values()]
          .filter((r) => r.quotationNumber === quotationNumber)
          .sort((a, b) => a.revisionNumber - b.revisionNumber)
          .map((r) => ({
            id: r.id,
            quotationNumber: r.quotationNumber,
            revisionNumber: r.revisionNumber,
            displayNumber: r.displayNumber,
            status: r.status,
            supersedesQuotationId: r.supersedesQuotationId,
            supersededBy: r.supersededBy,
            supersededAt: r.supersededAt,
            currencyCode: r.currencyCode,
            grandTotal: r.grandTotal,
            issuedAt: r.issuedAt,
            acceptedAt: r.acceptedAt,
            createdAt: r.createdAt,
          }));
      },
      async listStatusHistory(quotationId) {
        return self.history
          .filter((hi) => hi.quotationId === quotationId)
          .map((hi) => structuredClone(hi));
      },
      async listDocuments(quotationId) {
        return self.docs
          .filter((d) => d.quotationId === quotationId)
          .map((d) => structuredClone(d));
      },
      async findQuotationDocumentWithStorage(quotationId, documentId) {
        const rec = [...self.storedDocs.values()].find(
          (d) => d.quotationId === quotationId && d.documentId === documentId,
        );
        return rec ? structuredClone(rec) : null;
      },
      async createAndAttachQuotationDocument(input: CreateAndAttachQuotationDocumentRepoInput) {
        if (self.injectFailureAt === 'duplicateOfficialDoc' && input.isOfficialIssuedCopy) {
          throw Object.assign(new Error('Duplicate official PDF'), {
            code: '23505',
            constraint: 'quotation_docs_official_pdf_uq',
          });
        }
        if (input.isOfficialIssuedCopy) {
          const dupOfficial = self.docs.some(
            (d) =>
              d.quotationId === input.quotationId &&
              d.revisionNumber === input.revisionNumber &&
              d.documentKind === 'QUOTATION_PDF' &&
              d.isOfficialIssuedCopy,
          );
          if (dupOfficial) {
            throw ApiError.conflict('An official PDF copy already exists for this quotation revision');
          }
        }
        const docId = crypto.randomUUID();
        const qdId = crypto.randomUUID();
        const now = new Date(self.currentTime);
        const rec: QuotationDocumentRecord = {
          id: qdId,
          quotationId: input.quotationId,
          documentId: docId,
          documentKind: input.documentKind,
          revisionNumber: input.revisionNumber,
          generatedAt: input.generatedAt,
          generatedBy: input.generatedBy,
          isOfficialIssuedCopy: input.isOfficialIssuedCopy,
          createdAt: now,
          fileName: input.originalFilename,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
        };
        self.docs.push(rec);
        self.storedDocs.set(docId, {
          quotationDocumentId: qdId,
          quotationId: input.quotationId,
          documentId: docId,
          documentKind: input.documentKind,
          revisionNumber: input.revisionNumber,
          generatedAt: input.generatedAt,
          generatedBy: input.generatedBy,
          isOfficialIssuedCopy: input.isOfficialIssuedCopy,
          createdAt: now,
          fileName: input.originalFilename,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          isActive: true,
          deletedAt: null,
        });
        return structuredClone(rec);
      },
      async attachExistingOfficialPdfDocument(input: AttachExistingOfficialPdfRepoInput) {
        const qdId = crypto.randomUUID();
        const rec: QuotationDocumentRecord = {
          id: qdId,
          quotationId: input.quotationId,
          documentId: input.documentId,
          documentKind: 'QUOTATION_PDF',
          revisionNumber: input.revisionNumber,
          generatedAt: input.generatedAt,
          generatedBy: input.generatedBy,
          isOfficialIssuedCopy: true,
          createdAt: new Date(self.currentTime),
          fileName: 'attached.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 100,
          sha256Checksum: 'e'.repeat(64),
        };
        self.docs.push(rec);
        return structuredClone(rec);
      },
      async tryAcquireObjectAdvisoryLock() {
        return true;
      },
      async tryAcquireObjectSharedAdvisoryLock() {
        return !self.blockSharedDownloadLock;
      },
      async existsDocumentByStorageKey(storageKey) {
        return [...self.storedDocs.values()].some((d) => d.storageKey === storageKey);
      },
    };

    const costingRepo = {
      async lockAndSnapshotApprovedCostingForItems(
        itemSelections: ReadonlyArray<QuotationItemCostingSelection>,
      ) {
        return itemSelections.map((sel) => {
          const snap = self.snapshots.get(sel.rfqItemId);
          assert.ok(snap, `Missing costing snapshot for ${sel.rfqItemId}`);
          return structuredClone(snap);
        });
      },
    };

    return new QuotationService({
      quotationRepo: repo,
      costingRepo,
      sequenceService: {
        allocateNextNumber: async () => {
          self.sequenceCounter += 1;
          return {
            documentNumber: `QTN-2026-${String(self.sequenceCounter).padStart(4, '0')}`,
            sequenceNumber: self.sequenceCounter,
            period: '2026',
          };
        },
      },
      auditService: {
        record: async (entry) => {
          if (self.injectFailureAt === 'audit') {
            throw new Error('Simulated audit failure');
          }
          self.audits.push({
            action: entry.action,
            actorUserId: entry.actorUserId ?? null,
            entityId: entry.entityId ?? null,
            metadata: entry.metadata,
          });
          return {
            id: crypto.randomUUID(),
            ...entry,
            actorUserId: entry.actorUserId ?? null,
            actorEmail: null,
            entityId: entry.entityId ?? null,
            previousValues: entry.previousValues ?? null,
            updatedValues: entry.updatedValues ?? null,
            metadata: entry.metadata ?? {},
            ipAddress: entry.ipAddress ?? null,
            userAgent: entry.userAgent ?? null,
            createdAt: new Date(self.currentTime),
          };
        },
      },
      runTx: async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
        const snap = self.snapshotState();
        try {
          return await fn({} as unknown as DatabaseTransaction);
        } catch (err) {
          self.restoreState(snap);
          throw err;
        }
      },
      storageProvider: self.storage,
      now: () => new Date(self.currentTime),
      supportedCurrencies: ['INR', 'USD'],
      allowSelfApproval: options.allowSelfApproval ?? false,
    });
  }
}

describe('Phase 2G.4 — Quotation PDF Rendering & Commercial Annexure', () => {
  it('renders multi-page A4 QUOTATION_PDF with repeating headers, page numbers, charges, GST breakdown, and accurate extracted text', async () => {
    const harness = new Phase2G4Harness();
    const service = harness.createService();

    // Create base quotation, then clone many lines into a detail fixture to trigger genuine multi-page pagination
    const created = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        contactId: CONTACT_A_ID,
        gstSupplyType: 'INTRA_STATE',
        placeOfSupplyState: 'Gujarat',
        items: [
          {
            rfqItemId: ITEM_1_ID,
            quotedQuantity: '100.000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '15000.0000',
            oneTimeToolingDescription: 'CNC Progressive Die Set <script>alert(1)</script>',
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '84804900',
              gstRatePct: '18.0000',
              discountEligible: false,
            },
          },
          {
            rfqItemId: ITEM_2_ID,
            quotedQuantity: '50.000',
            hsnSacCode: '76169990',
            gstRatePct: '12.0000',
          },
        ],
        terms: [
          {
            clauseOrder: 1,
            category: 'PAYMENT',
            title: 'Payment Schedule',
            body: '50% advance with tooling PO, balance within 30 days of delivery.',
          },
          {
            clauseOrder: 2,
            category: 'DELIVERY',
            title: 'Lead Time & Incoterms',
            body: 'Ex-Works Vadodara within 6 weeks of drawing approval.',
          },
          {
            clauseOrder: 3,
            category: 'WARRANTY',
            title: 'Quality & Dimensional Warranty',
            body: 'Parts guaranteed against manufacturing defects for 12 months from dispatch.',
          },
        ],
      },
      { userId: CREATOR_USER_ID },
    );

    const expandedItems: QuotationItemRecord[] = [];
    for (let idx = 0; idx < 22; idx++) {
      const baseItem = created.items[idx % 2]!;
      expandedItems.push({
        ...baseItem,
        lineNumber: idx + 1,
        frozenDescription: `${baseItem.frozenDescription ?? ''} — Precision Machining Spec Lot #${idx + 1} with CMM inspection report and hardness certificate.`,
      });
    }
    const multiPageSnapshot: QuotationDetailRecord = {
      ...created,
      header: {
        ...created.header,
        status: 'ISSUED',
        issueDate: '2026-03-01',
        validUntil: '2026-03-31',
      },
      items: expandedItems,
    };

    const pdfSvc = new QuotationPdfService();
    const rendered = await pdfSvc.renderQuotationDocument(multiPageSnapshot, {
      documentKind: 'QUOTATION_PDF',
      isPreview: false,
      watermarkText: null,
      generatedAt: new Date('2026-03-01T10:00:00.000Z'),
    });

    assert.equal(rendered.mimeType, 'application/pdf');
    assert.equal(rendered.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
    assert.ok(rendered.pageCount >= 2, `Expected multi-page PDF, got ${rendered.pageCount} pages`);

    const parsed = await extractPdfTextAndPageCount(rendered.buffer);
    assert.equal(parsed.pageCount, rendered.pageCount);
    assert.ok(parsed.pages[0]!.includes('Page 1 of'));
    assert.ok(parsed.pages[1]!.includes('Page 2 of'));
    // Repeating table header appears on continuation page
    assert.ok(parsed.pages[1]!.includes('HSN/SAC'));
    assert.ok(parsed.pages[1]!.includes('Unit Price'));
    assert.ok(parsed.fullText.includes('Rollamo Die & Tool Pvt. Ltd.'));
    assert.ok(parsed.fullText.includes('24AABCR1234E1Z5'));
    assert.ok(parsed.fullText.includes('Acme Motors India Pvt. Ltd.'));
    assert.ok(parsed.fullText.includes(created.header.displayNumber));
    assert.ok(parsed.fullText.includes('CGST Total'));
    assert.ok(parsed.fullText.includes('SGST Total'));
    assert.ok(parsed.fullText.includes('Amount in Words:'));
    assert.ok(parsed.fullText.includes('Payment Schedule'));
    assert.ok(!parsed.fullText.includes('DRAFT PREVIEW'));
    // Malicious script tags rendered harmlessly as literal sanitized text, zero script evaluation
    assert.ok(parsed.fullText.includes('Progressive Die Set'));
    assert.ok(parsed.fullText.includes('<script>') || parsed.fullText.includes('alert(1)'));
  });

  it('renders INTER_STATE, EXPORT_ZERO_RATED, and COMMERCIAL_ANNEXURE PDFs without leaking internal raw-material cost/margin', async () => {
    const pdfSvc = new QuotationPdfService();
    const harness = new Phase2G4Harness();
    const service = harness.createService();

    // Update customer to another state for INTER_STATE IGST + test export separately
    harness.customers.set(CUST_A_ID, {
      ...harness.customers.get(CUST_A_ID)!,
      gstin: '27AAACA9999E1Z2',
      billingState: 'Maharashtra',
    });

    const interQuote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        gstSupplyType: 'INTER_STATE',
        placeOfSupplyState: 'Maharashtra',
        items: [
          {
            rfqItemId: ITEM_1_ID,
            quotedQuantity: '100.000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeChargesAmount: '2500.0000',
            oneTimeChargesDescription: 'ISPM-15 Crate Packing',
            oneTimeChargesTax: {
              taxTreatment: 'EXEMPT',
              hsnSacCode: null,
              gstRatePct: '0.0000',
              discountEligible: false,
            },
          },
        ],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30 days' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: CREATOR_USER_ID },
    );

    const annexure = await pdfSvc.renderQuotationDocument(interQuote, {
      documentKind: 'COMMERCIAL_ANNEXURE',
      isPreview: false,
      watermarkText: null,
    });
    const parsedAnnex = await extractPdfTextAndPageCount(annexure.buffer);
    assert.ok(parsedAnnex.fullText.includes('COMMERCIAL ANNEXURE'));
    assert.ok(parsedAnnex.fullText.includes('SCHEDULE A'));
    assert.ok(parsedAnnex.fullText.includes('87089900'));
    assert.ok(parsedAnnex.fullText.includes('IGST Total'));
    assert.ok(parsedAnnex.fullText.includes('ISPM-15 Crate Packing'));
    // Must NEVER expose internal Costing sheet unitCost (`380.0000`) or CST numbers in customer annexure
    assert.ok(!parsedAnnex.fullText.includes('380.00'));
    assert.ok(!parsedAnnex.fullText.includes('CST-2026-0001'));

    // Also test preview vs official watermark distinction
    const preview = await service.previewQuotationPdf(interQuote.header.id, { userId: READONLY_USER_ID });
    const parsedPrev = await extractPdfTextAndPageCount(preview.buffer);
    assert.ok(parsedPrev.fullText.includes('DRAFT PREVIEW'));

    // Enforce bounded page limit DoS defense
    const oversizedDetail: QuotationDetailRecord = {
      ...interQuote,
      items: Array.from({ length: 1800 }, (_, i) => ({
        ...interQuote.items[0]!,
        lineNumber: i + 1,
        frozenDescription: 'Repeated line item padding for strict page limit guard verification '.repeat(4),
      })),
    };
    await assert.rejects(
      () => pdfSvc.renderQuotationDocument(oversizedDetail),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /page limit/i.test(err.message),
    );
  });
});

describe('Phase 2G.4 — Atomic Issuance, Storage Security & Soft-Delete Protection', () => {
  it('generates and stores official PDF atomically on issue, enforces historical snapshot immutability, and blocks concurrent/duplicate issuance', async () => {
    const harness = new Phase2G4Harness();
    const service = harness.createService();

    const quote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        contactId: CONTACT_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: CREATOR_USER_ID },
    );

    await service.submitQuotationForApproval(quote.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(quote.header.id, {}, { userId: APPROVER_USER_ID });

    const issued = await service.issueQuotation(
      quote.header.id,
      { issueDate: '2026-03-01' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(issued.header.status, 'ISSUED');
    assert.equal(issued.documents.length, 1);
    const officialDoc = issued.documents[0]!;
    assert.equal(officialDoc.documentKind, 'QUOTATION_PDF');
    assert.equal(officialDoc.isOfficialIssuedCopy, true);
    assert.equal(officialDoc.revisionNumber, 1);
    assert.equal(officialDoc.mimeType, 'application/pdf');

    // Stored binary exists in private storage and pending marker was cleaned after commit
    const storedMeta = harness.storedDocs.get(officialDoc.documentId)!;
    assert.ok(await harness.storage.exists(storedMeta.storageKey));
    const pendingScan = await harness.storage.listPendingMarkers();
    assert.equal(pendingScan.activeKeys.size, 0);

    // Storage reconciliation does NOT delete quotation PDF (known key check)
    const docRepoMock: DocumentRepositoryContract = {
      createAndLink: async () => {
        throw new Error('unused');
      },
      listActiveByOwner: async () => ({ items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
      findActiveByOwnerAndDocumentId: async () => null,
      findByIdForUpdate: async () => null,
      countLinksForDocument: async () => 0,
      softDeleteDocument: async () => null,
      listSoftDeletedDocuments: async () => [],
      listAllStorageKeys: async () => [storedMeta.storageKey],
      existsByStorageKey: async (key) => key === storedMeta.storageKey,
      acquireReconciliationAdvisoryLock: async () => true,
      tryAcquireObjectAdvisoryLock: async () => true,
      tryAcquireObjectSharedAdvisoryLock: async () => true,
    };
    const docSvc = createDocumentService({
      docRepo: docRepoMock,
      defaultStorageProvider: harness.storage,
      runInTransaction: async (fn) => fn({} as unknown as DatabaseTransaction),
      nodeEnv: 'test',
    });
    const recRes = await docSvc.reconcileStorage({ orphanGracePeriodMs: 0 });
    assert.equal(recRes.deletedOrphans.length, 0);
    assert.ok(await harness.storage.exists(storedMeta.storageKey));

    // Customer & Org master records change AFTER issuance — downloaded official PDF remains historical!
    harness.customers.set(CUST_A_ID, {
      ...harness.customers.get(CUST_A_ID)!,
      name: 'Renamed Future Customer Name',
    });
    harness.org.legalName = 'Future Org Name Ltd.';

    const dl = await service.prepareQuotationDocumentDownload(
      issued.header.id,
      officialDoc.documentId,
      { userId: READONLY_USER_ID },
    );
    const dlChunks: Buffer[] = [];
    for await (const ch of dl.stream) {
      dlChunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    }
    await dl.closeHandle();
    const downloadedBuf = Buffer.concat(dlChunks);
    const actualSha = crypto.createHash('sha256').update(downloadedBuf).digest('hex');
    assert.equal(actualSha, officialDoc.sha256Checksum);

    const parsedDownloaded = await extractPdfTextAndPageCount(downloadedBuf);
    assert.ok(parsedDownloaded.fullText.includes('Acme Motors India Pvt. Ltd.'));
    assert.ok(parsedDownloaded.fullText.includes('Rollamo Die & Tool Pvt. Ltd.'));
    assert.ok(!parsedDownloaded.fullText.includes('Renamed Future Customer Name'));

    // Concurrent/duplicate issue rejected with 409 and never creates a 2nd official PDF
    await assert.rejects(
      () => service.issueQuotation(quote.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.equal((await service.listQuotationDocuments(issued.header.id, { userId: READONLY_USER_ID })).length, 1);
  });

  it('rolls back issuance state and compensates orphaned PDF object when DB or audit fails during issue', async () => {
    const harness = new Phase2G4Harness();
    const service = harness.createService();

    const quote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(quote.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(quote.header.id, {}, { userId: APPROVER_USER_ID });

    harness.injectFailureAt = 'audit';
    await assert.rejects(
      () => service.issueQuotation(quote.header.id, { issueDate: '2026-03-01' }, { userId: CREATOR_USER_ID }),
      /Simulated audit failure/,
    );
    harness.injectFailureAt = null;

    const afterFailure = await service.getQuotationById(quote.header.id, { userId: READONLY_USER_ID });
    assert.equal(afterFailure.header.status, 'APPROVED');
    assert.equal(afterFailure.documents.length, 0);
    // Physical file and pending marker were both compensated cleanly
    assert.equal((await harness.storage.listStoredObjects()).length, 0);
    assert.equal((await harness.storage.listPendingMarkers()).activeKeys.size, 0);
  });

  it('detects tampered storage object checksums cleanly and rejects quotation document soft-deletion', async () => {
    const harness = new Phase2G4Harness();
    const service = harness.createService();

    const quote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(quote.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(quote.header.id, {}, { userId: APPROVER_USER_ID });
    const issued = await service.issueQuotation(quote.header.id, {}, { userId: CREATOR_USER_ID });
    const officialDoc = issued.documents[0]!;
    const storedMeta = harness.storedDocs.get(officialDoc.documentId)!;

    // Document soft-delete service refuses to delete documents attached to quotation_documents
    const docSvc = createDocumentService({
      docRepo: {
        createAndLink: async () => {
          throw new Error('unused');
        },
        listActiveByOwner: async () => ({ items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
        findActiveByOwnerAndDocumentId: async () => ({
          id: officialDoc.documentId,
          originalFilename: officialDoc.fileName!,
          storageProvider: 'local',
          storageKey: storedMeta.storageKey,
          mimeType: 'application/pdf',
          fileSizeBytes: storedMeta.fileSizeBytes,
          sha256Checksum: storedMeta.sha256Checksum,
          uploadedBy: CREATOR_USER_ID,
          uploadedAt: new Date(),
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        }),
        findByIdForUpdate: async () => ({
          id: officialDoc.documentId,
          originalFilename: officialDoc.fileName!,
          storageProvider: 'local',
          storageKey: storedMeta.storageKey,
          mimeType: 'application/pdf',
          fileSizeBytes: storedMeta.fileSizeBytes,
          sha256Checksum: storedMeta.sha256Checksum,
          uploadedBy: CREATOR_USER_ID,
          uploadedAt: new Date(),
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        }),
        countLinksForDocument: async () => 1,
        hasEngineeringRevisionReference: async () => false,
        hasQuotationDocumentReference: async () => true,
        softDeleteDocument: async () => null,
        listSoftDeletedDocuments: async () => [],
        listAllStorageKeys: async () => [],
        existsByStorageKey: async () => true,
        acquireReconciliationAdvisoryLock: async () => true,
        tryAcquireObjectAdvisoryLock: async () => true,
        tryAcquireObjectSharedAdvisoryLock: async () => true,
      },
      ownershipRegistry: {
        resolveAndVerifyOwner: async () => ({
          ownerType: 'CUSTOMER',
          ownerId: CUST_A_ID,
          customerId: CUST_A_ID,
          enquiryId: null,
          rfqId: null,
          isUploadAllowed: true,
        }),
      },
      runInTransaction: async (fn) => fn({} as unknown as DatabaseTransaction),
    });

    await assert.rejects(
      () =>
        docSvc.softDeleteDocument(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          officialDoc.documentId,
          { userId: CREATOR_USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /quotation/i.test(err.message),
    );

    // Overwrite file on disk -> integrity check fails closed
    const [shard, fileUuid] = storedMeta.storageKey.split('/') as [string, string];
    const objPath = path.join(harness.storageRoot, 'objects', shard, fileUuid);
    await fs.writeFile(objPath, Buffer.from('corrupted pdf bytes'), 'utf8');

    await assert.rejects(
      () =>
        service.prepareQuotationDocumentDownload(issued.header.id, officialDoc.documentId, {
          userId: READONLY_USER_ID,
        }),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 500 &&
        err.code === 'DOCUMENT_INTEGRITY_ERROR',
    );
    assert.ok(harness.audits.some((a) => a.action === 'DOCUMENT_INTEGRITY_FAILED'));
  });
});

describe('Phase 2G.4 — HTTP API, RBAC, CSRF, Multi-Org Isolation & Full Lifecycle Integration', () => {
  it('enforces 401 unauthenticated across all 21 mounted /api/v1/quotations routes on real createApp()', async () => {
    const realApp = createApp();
    const server = http.createServer(realApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    openServers.push(server);

    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/quotations' },
      { method: 'POST', path: '/api/v1/quotations', body: {} },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}` },
      { method: 'PATCH', path: `/api/v1/quotations/${UNKNOWN_UUID}`, body: {} },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/revisions` },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/revise`, body: { reason: 'x' } },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/history` },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/submit`, body: {} },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/approve`, body: {} },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/reject`, body: { reason: 'x' } },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/return-to-draft`, body: { reason: 'x' } },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/issue`, body: {} },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/send`, body: { recipientEmail: 'a@b.com' } },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/accept`, body: { customerPoReference: 'PO1', customerAcceptanceDate: '2026-03-01' } },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/expire`, body: {} },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/cancel`, body: { reason: 'x' } },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/pdf/preview` },
      { method: 'POST', path: `/api/v1/quotations/${UNKNOWN_UUID}/documents/annexure`, body: {} },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/documents` },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/documents/${UNKNOWN_UUID}` },
      { method: 'GET', path: `/api/v1/quotations/${UNKNOWN_UUID}/documents/${UNKNOWN_UUID}/download` },
    ];

    assert.equal(endpoints.length, 21);
    for (const ep of endpoints) {
      const resp = await httpRequest(server, ep.method, ep.path, { body: ep.body });
      assert.equal(resp.status, 401, `Expected 401 on ${ep.method} ${ep.path}, got ${resp.status}`);
    }
  });

  it('executes complete HTTP API commercial workflow with RBAC, CSRF, PDF download, annexure, revision, send/accept, cross-org & IDOR rejection', async () => {
    const harness = new Phase2G4Harness();
    const service = harness.createService({ allowSelfApproval: false });

    let currentUser = harness.users.get(CREATOR_USER_ID)!;
    const rbac = createRbacMiddleware({ securityEventRepo: { record: async () => {} } });
    const csrf = createCsrfMiddleware({
      getAllowedOrigins: () => [TEST_ORIGIN],
      getCsrfCookieName: () => 'csrf_token',
      getCsrfHeaderName: () => 'x-csrf-token',
      getCsrfSecret: () => TEST_CSRF_SECRET,
      getRefreshCookieName: () => 'refresh_token',
      securityEventRepo: { record: async () => {} },
    });

    const api = express();
    api.use(express.json());
    api.use(cookieParser());
    api.use(
      '/api/v1/quotations',
      createQuotationRoutes({
        authMiddleware: (req, _res, next) => {
          req.user = currentUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        csrfMiddleware: csrf,
        permissionMiddleware: rbac.requirePermission,
        anyPermissionMiddleware: rbac.requireAnyPermission,
        controller: createQuotationController(service),
      }),
    );
    api.use(errorMiddleware);

    const server = http.createServer(api);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    openServers.push(server);

    const csrfHeaders = (): Record<string, string> => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return { Origin: TEST_ORIGIN, Cookie: `csrf_token=${token}`, 'X-CSRF-Token': token };
    };

    // 1. Missing CSRF blocked (403)
    const missingCsrf = await httpRequest(server, 'POST', '/api/v1/quotations', { body: {} });
    assert.equal(missingCsrf.status, 403);

    // 2. Numeric JS value for decimal string rejected (400 validation)
    const badDecimal = await httpRequest(server, 'POST', '/api/v1/quotations', {
      headers: csrfHeaders(),
      body: {
        customerId: CUST_A_ID,
        items: [
          {
            rfqItemId: ITEM_1_ID,
            unitSellingPrice: 520,
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
          },
        ],
      },
    });
    assert.equal(badDecimal.status, 400);

    // 3. Create Draft Quotation (201)
    const createResp = await httpRequest(server, 'POST', '/api/v1/quotations', {
      headers: csrfHeaders(),
      body: {
        customerId: CUST_A_ID,
        contactId: CONTACT_A_ID,
        items: [
          {
            rfqItemId: ITEM_1_ID,
            quotedQuantity: '100.000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '15000.0000',
            oneTimeToolingDescription: 'Progressive Die Set',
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
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
    });
    assert.equal(createResp.status, 201);
    const createdBody = createResp.json<{ success: true; data: QuotationDetailRecord }>();
    const q1Id = createdBody.data.header.id;
    assert.equal(createdBody.data.header.displayNumber, 'QTN-2026-0001 R01');
    assert.equal(createdBody.data.header.status, 'DRAFT');

    // 4. List + Get + Preview PDF
    const listResp = await httpRequest(server, 'GET', '/api/v1/quotations?status=DRAFT&page=1&limit=10');
    assert.equal(listResp.status, 200);
    const listJson = listResp.json<{ success: true; data: unknown[]; meta: { total: number } }>();
    assert.equal(listJson.meta.total, 1);

    const previewResp = await httpRequest(server, 'GET', `/api/v1/quotations/${q1Id}/pdf/preview`);
    assert.equal(previewResp.status, 200);
    assert.equal(previewResp.headers.get('content-type'), 'application/pdf');
    assert.equal(previewResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(previewResp.headers.get('cache-control'), 'no-store');
    assert.match(previewResp.headers.get('content-disposition') ?? '', /Quotation-QTN-2026-0001-R01-Preview\.pdf/);
    const prevParsed = await extractPdfTextAndPageCount(previewResp.buffer);
    assert.ok(prevParsed.fullText.includes('DRAFT PREVIEW'));

    // 5. PATCH update draft + Submit -> Reject -> Return to draft -> Re-submit
    const patchResp = await httpRequest(server, 'PATCH', `/api/v1/quotations/${q1Id}`, {
      headers: csrfHeaders(),
      body: { validityDays: 45 },
    });
    assert.equal(patchResp.status, 200);
    assert.equal(patchResp.json<{ data: QuotationDetailRecord }>().data.header.validityDays, 45);

    assert.equal(
      (await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/submit`, { headers: csrfHeaders() })).status,
      200,
    );

    // Creator lacks approve permission -> 403
    assert.equal(
      (await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/approve`, { headers: csrfHeaders() })).status,
      403,
    );

    // Switch to approver: Reject -> Return to draft -> Submit (creator) -> Approve (approver)
    currentUser = harness.users.get(APPROVER_USER_ID)!;
    assert.equal(
      (
        await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/reject`, {
          headers: csrfHeaders(),
          body: { reason: 'Confirm tooling warranty period' },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/return-to-draft`, {
          headers: csrfHeaders(),
          body: { reason: 'Reopen for clause update' },
        })
      ).status,
      200,
    );

    currentUser = harness.users.get(CREATOR_USER_ID)!;
    assert.equal(
      (await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/submit`, { headers: csrfHeaders() })).status,
      200,
    );
    currentUser = harness.users.get(APPROVER_USER_ID)!;
    assert.equal(
      (
        await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/approve`, {
          headers: csrfHeaders(),
          body: { approvalNotes: 'Approved for release' },
        })
      ).status,
      200,
    );

    // 6. Issue via HTTP -> generates official stored QUOTATION_PDF
    currentUser = harness.users.get(CREATOR_USER_ID)!;
    const issueResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/issue`, {
      headers: csrfHeaders(),
      body: { issueDate: '2026-03-01', remarks: 'Official customer release' },
    });
    assert.equal(issueResp.status, 200);
    const issuedQuote = issueResp.json<{ success: true; data: QuotationDetailRecord }>().data;
    assert.equal(issuedQuote.header.status, 'ISSUED');
    assert.equal(issuedQuote.header.validUntil, '2026-04-15');
    assert.equal(issuedQuote.documents.length, 1);

    const officialDoc = issuedQuote.documents[0]!;
    // List docs & get doc metadata ensure NO internal storageKey/storageRoot leaked
    const docsListResp = await httpRequest(server, 'GET', `/api/v1/quotations/${q1Id}/documents`);
    assert.equal(docsListResp.status, 200);
    const docsRaw = docsListResp.buffer.toString('utf8');
    assert.ok(!docsRaw.includes('storageKey'));
    assert.ok(!docsRaw.includes(harness.storageRoot));

    const docMetaResp = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q1Id}/documents/${officialDoc.documentId}`,
    );
    assert.equal(docMetaResp.status, 200);
    assert.equal(docMetaResp.json<{ data: QuotationDocumentRecord }>().data.isOfficialIssuedCopy, true);

    // Download official PDF via streaming endpoint & verify SHA-256 + extracted text
    const downloadResp = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q1Id}/documents/${officialDoc.documentId}/download`,
    );
    assert.equal(downloadResp.status, 200);
    assert.equal(downloadResp.headers.get('content-type'), 'application/pdf');
    assert.equal(downloadResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(downloadResp.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    const dlSha = crypto.createHash('sha256').update(downloadResp.buffer).digest('hex');
    assert.equal(dlSha, officialDoc.sha256Checksum);
    const dlParsed = await extractPdfTextAndPageCount(downloadResp.buffer);
    assert.ok(dlParsed.fullText.includes('COMMERCIAL QUOTATION'));
    assert.ok(dlParsed.fullText.includes('2026-04-15'));

    // 7. Generate Commercial Annexure (201) + download + check RBAC on readonly user
    currentUser = harness.users.get(READONLY_USER_ID)!;
    assert.equal(
      (
        await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/documents/annexure`, {
          headers: csrfHeaders(),
          body: {},
        })
      ).status,
      403,
    );

    currentUser = harness.users.get(CREATOR_USER_ID)!;
    const annexResp = await httpRequest(
      server,
      'POST',
      `/api/v1/quotations/${q1Id}/documents/annexure`,
      {
        headers: csrfHeaders(),
        body: { remarks: 'Commercial HSN summary attachment' },
      },
    );
    assert.equal(annexResp.status, 201);
    const annexDoc = annexResp.json<{ data: QuotationDocumentRecord }>().data;
    assert.equal(annexDoc.documentKind, 'COMMERCIAL_ANNEXURE');
    assert.equal(annexDoc.isOfficialIssuedCopy, false);

    // 8. Record manual external delivery (`send` — metadata only, no email dispatch) + `accept`
    const sendResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/send`, {
      headers: csrfHeaders(),
      body: { recipientEmail: 'buyer@acmemotors.in', remarks: 'Uploaded to Acme vendor portal' },
    });
    assert.equal(sendResp.status, 200);
    assert.equal(sendResp.json<{ data: QuotationDetailRecord }>().data.header.status, 'SENT');

    const acceptResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q1Id}/accept`, {
      headers: csrfHeaders(),
      body: {
        customerPoReference: 'PO-ACME-2026-77',
        customerAcceptanceDate: '2026-03-05',
      },
    });
    assert.equal(acceptResp.status, 200);
    assert.equal(acceptResp.json<{ data: QuotationDetailRecord }>().data.header.status, 'ACCEPTED');

    // 9. History & Revisions & Second Quotation Revise / Expire / Cancel
    const histResp = await httpRequest(server, 'GET', `/api/v1/quotations/${q1Id}/history`);
    assert.equal(histResp.status, 200);
    assert.ok(histResp.json<{ data: unknown[] }>().data.length >= 6);

    // Create R01 for expiry/revision/cancellation tests
    const q2Create = await httpRequest(server, 'POST', '/api/v1/quotations', {
      headers: csrfHeaders(),
      body: {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_2_ID, hsnSacCode: '76169990', gstRatePct: '18.0000' }],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Net 30' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'Ex-Works' },
        ],
      },
    });
    const q2Id = q2Create.json<{ data: QuotationDetailRecord }>().data.header.id;
    await httpRequest(server, 'POST', `/api/v1/quotations/${q2Id}/submit`, { headers: csrfHeaders() });
    currentUser = harness.users.get(APPROVER_USER_ID)!;
    await httpRequest(server, 'POST', `/api/v1/quotations/${q2Id}/approve`, { headers: csrfHeaders() });
    currentUser = harness.users.get(CREATOR_USER_ID)!;
    await httpRequest(server, 'POST', `/api/v1/quotations/${q2Id}/issue`, {
      headers: csrfHeaders(),
      body: { issueDate: '2026-03-01' },
    });

    // Cross-quotation IDOR check: officialDoc belongs to q1Id, accessing under q2Id must return 404
    const crossDocResp = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q2Id}/documents/${officialDoc.documentId}/download`,
    );
    assert.equal(crossDocResp.status, 404);

    // Path traversal attempt in documentId rejected by UUID validation (400)
    const traversalResp = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q2Id}/documents/..%2F..%2Fetc%2Fpasswd/download`,
    );
    assert.equal(traversalResp.status, 400);

    // Revise q2 (ISSUED -> SUPERSEDED, creates R02 DRAFT)
    const reviseResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q2Id}/revise`, {
      headers: csrfHeaders(),
      body: { reason: 'Customer requested 5% volume rebate' },
    });
    assert.equal(reviseResp.status, 201);
    const r2Id = reviseResp.json<{ data: QuotationDetailRecord }>().data.header.id;
    assert.equal(reviseResp.json<{ data: QuotationDetailRecord }>().data.header.revisionNumber, 2);

    const revListResp = await httpRequest(server, 'GET', `/api/v1/quotations/${r2Id}/revisions`);
    assert.equal(revListResp.status, 200);
    assert.equal(revListResp.json<{ data: unknown[] }>().data.length, 2);

    // Cancel R02 (200)
    const cancelResp = await httpRequest(server, 'POST', `/api/v1/quotations/${r2Id}/cancel`, {
      headers: csrfHeaders(),
      body: { reason: 'Superseded by new customer inquiry' },
    });
    assert.equal(cancelResp.status, 200);
    assert.equal(cancelResp.json<{ data: QuotationDetailRecord }>().data.header.status, 'CANCELLED');

    // Cross-organization isolation check: switching active org hides q1Id from GET & download (404)
    harness.org.id = OTHER_ORG_ID;
    const crossOrgGet = await httpRequest(server, 'GET', `/api/v1/quotations/${q1Id}`);
    assert.equal(crossOrgGet.status, 404);
    const crossOrgDownload = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q1Id}/documents/${officialDoc.documentId}/download`,
    );
    assert.equal(crossOrgDownload.status, 404);
    harness.org.id = ORG_ID;

    // 10. Audit actions captured across PDF & HTTP operations
    const auditActions = new Set(harness.audits.map((a) => a.action));
    for (const expected of [
      'QUOTATION_CREATED',
      'QUOTATION_PDF_PREVIEWED',
      'QUOTATION_ISSUED',
      'QUOTATION_DOCUMENT_DOWNLOADED',
      'QUOTATION_ANNEXURE_GENERATED',
      'QUOTATION_SENT_RECORDED',
      'QUOTATION_ACCEPTED',
      'QUOTATION_REVISED',
      'QUOTATION_CANCELLED',
    ]) {
      assert.ok(auditActions.has(expected), `Missing audit action ${expected}`);
    }

    // 11. Sanity-verify EXPORT_ZERO_RATED PDF rendering, expire endpoint, & pure calculateQuotation check
    harness.customers.set(CUST_A_ID, {
      ...harness.customers.get(CUST_A_ID)!,
      gstin: null,
      billingState: 'Michigan',
      billingCountry: 'United States',
    });
    harness.rfqs.set(RFQ_1_ID, {
      ...harness.rfqs.get(RFQ_1_ID)!,
      currency: 'USD',
    });
    const origSnap1 = harness.snapshots.get(ITEM_1_ID)!;
    harness.snapshots.set(ITEM_1_ID, {
      ...origSnap1,
      currencyCode: 'USD',
      exchangeRateToInr: '83.500000',
      unitSellingPrice: '6.5000',
    });
    const q3Create = await httpRequest(server, 'POST', '/api/v1/quotations', {
      headers: csrfHeaders(),
      body: {
        customerId: CUST_A_ID,
        currencyCode: 'USD',
        exchangeRateToInr: '83.500000',
        gstSupplyType: 'EXPORT_ZERO_RATED',
        placeOfSupplyState: null,
        items: [
          {
            rfqItemId: ITEM_1_ID,
            unitSellingPrice: '6.5000',
            hsnSacCode: '87089900',
            gstRatePct: '0.0000',
          },
        ],
        terms: [
          { clauseOrder: 1, category: 'PAYMENT', title: 'Payment', body: 'Wire transfer 30 days' },
          { clauseOrder: 2, category: 'DELIVERY', title: 'Delivery', body: 'FOB Nhava Sheva' },
        ],
      },
    });
    assert.equal(q3Create.status, 201, `q3Create failed: ${q3Create.buffer.toString('utf8')}`);
    const q3Id = q3Create.json<{ data: QuotationDetailRecord }>().data.header.id;
    await httpRequest(server, 'POST', `/api/v1/quotations/${q3Id}/submit`, { headers: csrfHeaders() });
    currentUser = harness.users.get(APPROVER_USER_ID)!;
    await httpRequest(server, 'POST', `/api/v1/quotations/${q3Id}/approve`, { headers: csrfHeaders() });
    currentUser = harness.users.get(CREATOR_USER_ID)!;
    const q3IssuedResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q3Id}/issue`, {
      headers: csrfHeaders(),
      body: { issueDate: '2026-01-01' },
    });
    assert.equal(q3IssuedResp.status, 200);
    const q3OfficialDoc = q3IssuedResp.json<{ data: QuotationDetailRecord }>().data.documents[0]!;
    const q3Pdf = await httpRequest(
      server,
      'GET',
      `/api/v1/quotations/${q3Id}/documents/${q3OfficialDoc.documentId}/download`,
    );
    assert.equal(q3Pdf.status, 200);
    const q3Parsed = await extractPdfTextAndPageCount(q3Pdf.buffer);
    assert.ok(q3Parsed.fullText.includes('EXPORT_ZERO_RATED') || /Export\s*\/\s*Zero-Rated/i.test(q3Parsed.fullText));
    assert.ok(q3Parsed.fullText.includes('USD'));

    // Expire endpoint succeeds after validUntil
    const expireResp = await httpRequest(server, 'POST', `/api/v1/quotations/${q3Id}/expire`, {
      headers: csrfHeaders(),
      body: { asOfDate: '2026-03-10', reason: 'Validity window elapsed' },
    });
    assert.equal(expireResp.status, 200);
    assert.equal(expireResp.json<{ data: QuotationDetailRecord }>().data.header.status, 'EXPIRED');

    const snap1 = origSnap1;
    const calcResult = calculateQuotation({
      organizationId: ORG_ID,
      customerId: CUST_A_ID,
      customerNameSnapshot: 'Acme Motors India Pvt. Ltd.',
      customerGstinSnapshot: '24AAACA9999E1Z1',
      customerStateSnapshot: 'Gujarat',
      customerCountrySnapshot: 'India',
      issuerLegalNameSnapshot: harness.org.legalName,
      issuerGstinSnapshot: harness.org.gstin,
      issuerStateSnapshot: harness.org.state,
      issuerCountrySnapshot: harness.org.country,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      supportedCurrencies: ['INR', 'USD'],
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      headerDiscountType: 'NONE',
      headerDiscountValue: '0.0000',
      roundingStep: '0.0100',
      lines: [
        {
          lineNumber: 1,
          rfqId: RFQ_1_ID,
          rfqItemId: ITEM_1_ID,
          costingSheetId: SHEET_1_ID,
          costingQuantityBreakId: QB_1_ID,
          costingSnapshot: snap1,
          quotedQuantity: '10.000',
          unitSellingPrice: '520.0000',
          lineDiscountPct: '0.0000',
          hsnSacCode: '87089900',
          gstRatePct: '18.0000',
          oneTimeToolingAmount: '0.0000',
          oneTimeChargesAmount: '0.0000',
        },
      ],
    });
    assert.equal(calcResult.header.grandTotal, '6136.0000');
  });
});
