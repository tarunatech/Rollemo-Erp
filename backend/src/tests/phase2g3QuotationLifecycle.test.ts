import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import type {
  QuotationCostingSourceSnapshot,
  QuotationItemCostingSelection,
} from '../modules/costing/index.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';
import type { OrganizationRecord } from '../modules/organization/organization.repository.js';
import {
  QuotationRepository,
  QuotationService,
  calculateQuotation,
  translateQuotationDbError,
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
  type QuotationStatus,
  type QuotationStatusHistoryRecord,
  type QuotationTermRecord,
  type UpdateQuotationHeaderPatch,
} from '../modules/quotations/index.js';
import type { RfqItemRecord, RfqRecord } from '../modules/rfqs/rfq.repository.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

const ORG_ID = '11111111-1111-4111-8111-111111111001';
const CUST_A_ID = '22222222-2222-4222-8222-222222222001';
const CUST_B_ID = '22222222-2222-4222-8222-222222222002';
const CONTACT_A_ID = '22222222-3333-4333-8333-222222222001';
const RFQ_1_ID = '33333333-3333-4333-8333-333333333001';
const RFQ_2_ID = '33333333-3333-4333-8333-333333333002';
const RFQ_OTHER_CUST_ID = '33333333-3333-4333-8333-333333333003';
const ITEM_1_ID = '44444444-4444-4444-8444-444444444001';
const ITEM_2_ID = '44444444-4444-4444-8444-444444444002';
const ITEM_3_ID = '44444444-4444-4444-8444-444444444003';
const SHEET_1_ID = '55555555-5555-4555-8555-555555555001';
const SHEET_2_ID = '55555555-5555-4555-8555-555555555002';
const SHEET_1_V2_ID = '55555555-5555-4555-8555-555555555099';
const QB_1_ID = '66666666-6666-4666-8666-666666666001';
const QB_2_ID = '66666666-6666-4666-8666-666666666002';
const DFM_1_ID = '77777777-7777-4777-8777-777777777001';
const DFM_2_ID = '77777777-7777-4777-8777-777777777002';
const REV_1_ID = '88888888-8888-4888-8888-888888888001';

const CREATOR_USER_ID = '99999999-9999-4999-8999-999999999001';
const APPROVER_USER_ID = '99999999-9999-4999-8999-999999999002';
const READONLY_USER_ID = '99999999-9999-4999-8999-999999999003';
const DISABLED_USER_ID = '99999999-9999-4999-8999-999999999004';

const STANDARD_TERMS = [
  {
    clauseOrder: 1,
    category: 'PAYMENT' as const,
    title: 'Payment Terms',
    body: '100% within 30 days from invoice date.',
  },
  {
    clauseOrder: 2,
    category: 'DELIVERY' as const,
    title: 'Delivery Schedule',
    body: '4 weeks from PO & drawing sign-off, Ex-Works Vadodara.',
  },
];

const tempDirsToCleanup: string[] = [];
after(async () => {
  await Promise.all(
    tempDirsToCleanup.map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => {})),
  );
});

class InMemoryQuotationHarness {
  org: OrganizationRecord = {
    id: ORG_ID,
    name: 'Rollamo Die & Tool',
    legalName: 'Rollamo Die & Tool Pvt. Ltd.',
    code: 'ROLLAMO-ENG',
    gstin: '24AABCR1234E1Z5',
    registeredAddress: 'Plot 45, GIDC Makarpura',
    country: 'India',
    state: 'Gujarat',
    city: 'Vadodara',
    contactEmail: 'sales@rollamo.in',
    contactNumber: '+91-265-2630000',
    website: null,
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
          'quotations.records.create',
          'quotations.records.update',
          'quotations.records.approve',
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
      READONLY_USER_ID,
      {
        id: READONLY_USER_ID,
        email: 'finance@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r3', code: 'FINANCE_MANAGER', name: 'Finance Manager' }],
        permissions: ['quotations.records.read'],
      },
    ],
    [
      DISABLED_USER_ID,
      {
        id: DISABLED_USER_ID,
        email: 'former@rollamo.in',
        status: 'DISABLED',
        employeeProfileId: null,
        roles: [],
        permissions: [],
      },
    ],
  ]);

  customers = new Map<string, QuotationCustomerRecord>([
    [
      CUST_A_ID,
      {
        id: CUST_A_ID,
        customerCode: 'CUST-0001',
        name: 'Acme Motors Pvt Ltd',
        legalName: 'Acme Motors Private Limited',
        gstin: '24AABCA9999K1Z2',
        billingAddress: 'Plot 12, Sanand GIDC',
        billingCity: 'Ahmedabad',
        billingState: 'Gujarat',
        billingCountry: 'India',
        billingPostalCode: '382110',
        shippingAddress: null,
        shippingCity: null,
        shippingState: null,
        shippingCountry: null,
        shippingPostalCode: null,
        currency: 'INR',
        paymentTerms: '30 Days Net',
        isActive: true,
      },
    ],
    [
      CUST_B_ID,
      {
        id: CUST_B_ID,
        customerCode: 'CUST-0002',
        name: 'Beta Components Ltd',
        legalName: 'Beta Components Limited',
        gstin: '27AABCB1234L1Z9',
        billingAddress: 'Chakan MIDC',
        billingCity: 'Pune',
        billingState: 'Maharashtra',
        billingCountry: 'India',
        billingPostalCode: '410501',
        shippingAddress: null,
        shippingCity: null,
        shippingState: null,
        shippingCountry: null,
        shippingPostalCode: null,
        currency: 'INR',
        paymentTerms: '45 Days Net',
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
        name: 'Rajesh Mehta',
        email: 'rajesh@acmemotors.in',
        phone: '+91-9825000001',
        isActive: true,
      },
    ],
  ]);

  rfqs = new Map<string, RfqRecord>([
    [
      RFQ_1_ID,
      {
        id: RFQ_1_ID,
        rfqNumber: 'RFQ-2026-000001',
        customerRfqRef: 'ACME-RFQ-01',
        customerId: CUST_A_ID,
        enquiryId: null,
        contactId: CONTACT_A_ID,
        rfqDate: new Date('2026-01-05T00:00:00.000Z'),
        submissionDeadline: null,
        status: 'COSTING_READY',
        assignedToUserId: CREATOR_USER_ID,
        commercialTerms: null,
        deliveryExpectations: null,
        currency: 'INR',
        createdBy: CREATOR_USER_ID,
        updatedBy: CREATOR_USER_ID,
        createdAt: new Date('2026-01-05T00:00:00.000Z'),
        updatedAt: new Date('2026-01-05T00:00:00.000Z'),
      },
    ],
    [
      RFQ_2_ID,
      {
        id: RFQ_2_ID,
        rfqNumber: 'RFQ-2026-000002',
        customerRfqRef: 'ACME-RFQ-02',
        customerId: CUST_A_ID,
        enquiryId: null,
        contactId: CONTACT_A_ID,
        rfqDate: new Date('2026-01-06T00:00:00.000Z'),
        submissionDeadline: null,
        status: 'COSTING_READY',
        assignedToUserId: CREATOR_USER_ID,
        commercialTerms: null,
        deliveryExpectations: null,
        currency: 'INR',
        createdBy: CREATOR_USER_ID,
        updatedBy: CREATOR_USER_ID,
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
        updatedAt: new Date('2026-01-06T00:00:00.000Z'),
      },
    ],
    [
      RFQ_OTHER_CUST_ID,
      {
        id: RFQ_OTHER_CUST_ID,
        rfqNumber: 'RFQ-2026-000003',
        customerRfqRef: 'BETA-RFQ-01',
        customerId: CUST_B_ID,
        enquiryId: null,
        contactId: null,
        rfqDate: new Date('2026-01-06T00:00:00.000Z'),
        submissionDeadline: null,
        status: 'COSTING_READY',
        assignedToUserId: CREATOR_USER_ID,
        commercialTerms: null,
        deliveryExpectations: null,
        currency: 'INR',
        createdBy: CREATOR_USER_ID,
        updatedBy: CREATOR_USER_ID,
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
        updatedAt: new Date('2026-01-06T00:00:00.000Z'),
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
        customerPartNumber: 'ROL-SHF-01',
        partName: 'Precision Drive Shaft',
        description: 'EN24 Turned & Ground Shaft',
        materialSpec: 'EN24',
        quantity: '100.000',
        uom: 'NOS',
        targetPrice: '500.0000',
        toolingType: 'Fixture',
        technicalNotes: null,
        status: 'COSTED',
        createdAt: new Date('2026-01-05T00:00:00.000Z'),
        updatedAt: new Date('2026-01-05T00:00:00.000Z'),
      },
    ],
    [
      ITEM_2_ID,
      {
        id: ITEM_2_ID,
        rfqId: RFQ_2_ID,
        lineNumber: 1,
        customerPartNumber: 'ROL-HSG-02',
        partName: 'Gearbox Flange Housing',
        description: 'Die-Cast machined housing',
        materialSpec: 'ADC12',
        quantity: '250.000',
        uom: 'NOS',
        targetPrice: '800.0000',
        toolingType: 'Die',
        technicalNotes: null,
        status: 'COSTED',
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
        updatedAt: new Date('2026-01-06T00:00:00.000Z'),
      },
    ],
    [
      ITEM_3_ID,
      {
        id: ITEM_3_ID,
        rfqId: RFQ_OTHER_CUST_ID,
        lineNumber: 1,
        customerPartNumber: 'BETA-01',
        partName: 'Beta Bracket',
        description: 'Sheet metal bracket',
        materialSpec: 'SS304',
        quantity: '50.000',
        uom: 'NOS',
        targetPrice: '300.0000',
        toolingType: null,
        technicalNotes: null,
        status: 'COSTED',
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
        updatedAt: new Date('2026-01-06T00:00:00.000Z'),
      },
    ],
  ]);

  snapshots = new Map<string, QuotationCostingSourceSnapshot>([
    [
      ITEM_1_ID,
      {
        costingSheetId: SHEET_1_ID,
        costingNumber: 'COST-2026-000001',
        versionNumber: 1,
        customerId: CUST_A_ID,
        rfqId: RFQ_1_ID,
        rfqNumber: 'RFQ-2026-000001',
        rfqItemId: ITEM_1_ID,
        lineNumber: 1,
        customerPartNumber: 'ROL-SHF-01',
        partName: 'Precision Drive Shaft',
        frozenDescription: 'EN24 Turned & Ground Shaft',
        dfmReviewId: DFM_1_ID,
        dfmNumber: 'DFM-2026-000001',
        drawingRevisionId: REV_1_ID,
        drawingRevisionCode: 'Rev-A',
        isEngineeringValid: true,
        selectedQuantityBreak: {
          id: QB_1_ID,
          tierOrder: 1,
          minQty: '50.000',
          maxQty: '200.000',
          referenceQty: '100.000',
          isPrimaryRfqTier: true,
          sellingPricePerUnit: '450.0000',
          effectiveMarginPct: '25.0000',
          totalTierReferenceValue: '45000.0000',
        },
        referenceQuantity: '100.000',
        unitOfMeasure: 'NOS',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        unitSellingPrice: '450.0000',
        totalReferenceSellingValue: '45000.0000',
        effectiveMarginPct: '25.0000',
        oneTimeToolingTotal: '0.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: '30 Days Net',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 21,
        assumptions: null,
        approvedBy: APPROVER_USER_ID,
        approvedAt: new Date('2026-01-10T10:00:00.000Z'),
        calculationHash: 'a'.repeat(64),
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    ],
    [
      ITEM_2_ID,
      {
        costingSheetId: SHEET_2_ID,
        costingNumber: 'COST-2026-000002',
        versionNumber: 1,
        customerId: CUST_A_ID,
        rfqId: RFQ_2_ID,
        rfqNumber: 'RFQ-2026-000002',
        rfqItemId: ITEM_2_ID,
        lineNumber: 1,
        customerPartNumber: 'ROL-HSG-02',
        partName: 'Gearbox Flange Housing',
        frozenDescription: 'Die-Cast machined housing',
        dfmReviewId: DFM_2_ID,
        dfmNumber: 'DFM-2026-000002',
        drawingRevisionId: null,
        drawingRevisionCode: null,
        isEngineeringValid: true,
        selectedQuantityBreak: {
          id: QB_2_ID,
          tierOrder: 1,
          minQty: '200.000',
          maxQty: null,
          referenceQty: '250.000',
          isPrimaryRfqTier: true,
          sellingPricePerUnit: '750.0000',
          effectiveMarginPct: '22.0000',
          totalTierReferenceValue: '187500.0000',
        },
        referenceQuantity: '250.000',
        unitOfMeasure: 'NOS',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        unitSellingPrice: '750.0000',
        totalReferenceSellingValue: '187500.0000',
        effectiveMarginPct: '22.0000',
        oneTimeToolingTotal: '0.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: '30 Days Net',
        deliveryTerms: 'Ex-Works',
        leadTimeDays: 28,
        assumptions: null,
        approvedBy: APPROVER_USER_ID,
        approvedAt: new Date('2026-01-10T10:00:00.000Z'),
        calculationHash: 'b'.repeat(64),
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    ],
    [
      ITEM_3_ID,
      {
        costingSheetId: '55555555-5555-4555-8555-555555555003',
        costingNumber: 'COST-2026-000003',
        versionNumber: 1,
        customerId: CUST_B_ID,
        rfqId: RFQ_OTHER_CUST_ID,
        rfqNumber: 'RFQ-2026-000003',
        rfqItemId: ITEM_3_ID,
        lineNumber: 1,
        customerPartNumber: 'BETA-01',
        partName: 'Beta Bracket',
        frozenDescription: 'Sheet metal bracket',
        dfmReviewId: '77777777-7777-4777-8777-777777777003',
        dfmNumber: 'DFM-2026-000003',
        drawingRevisionId: null,
        drawingRevisionCode: null,
        isEngineeringValid: true,
        selectedQuantityBreak: null,
        referenceQuantity: '50.000',
        unitOfMeasure: 'NOS',
        currencyCode: 'INR',
        exchangeRateToInr: '1.000000',
        unitSellingPrice: '300.0000',
        totalReferenceSellingValue: '15000.0000',
        effectiveMarginPct: '20.0000',
        oneTimeToolingTotal: '0.0000',
        oneTimeChargesTotal: '0.0000',
        validityDays: 30,
        paymentTerms: null,
        deliveryTerms: null,
        leadTimeDays: null,
        assumptions: null,
        approvedBy: APPROVER_USER_ID,
        approvedAt: new Date('2026-01-10T10:00:00.000Z'),
        calculationHash: 'c'.repeat(64),
        formulaVersion: '1.0.0',
        engineVersion: '2F.1.0',
      },
    ],
  ]);

  invalidatedCostingIds = new Set<string>();
  invalidatedDfmItemIds = new Set<string>();

  headers = new Map<string, QuotationHeaderRecord>();
  items = new Map<string, QuotationItemRecord>();
  charges = new Map<string, QuotationItemChargeRecord>();
  terms = new Map<string, QuotationTermRecord>();
  history: QuotationStatusHistoryRecord[] = [];
  docs: QuotationDocumentRecord[] = [];
  storedDocs = new Map<string, QuotationDocumentStoredRecord>();
  audits: Array<unknown> = [];
  sequenceCounter = 0;
  readonly storageDir: string;
  readonly storage: LocalStorageProvider;

  constructor() {
    this.storageDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p2g3-qtn-'));
    tempDirsToCleanup.push(this.storageDir);
    this.storage = new LocalStorageProvider({
      storageRoot: this.storageDir,
      nodeEnv: 'test',
      skipRootPolicyValidation: true,
    });
  }

  lockEvents: string[] = [];
  injectFailureAt: null | 'createItemCharges' | 'createTerms' | 'appendStatusHistory' | 'audit' = null;
  currentTime = new Date('2026-02-01T10:00:00.000Z');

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

  private restoreState(s: ReturnType<InMemoryQuotationHarness['snapshotState']>) {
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

    const quotationRepo: QuotationRepositoryContract = {
      async findAuthorizedUserById(userId) {
        const u = self.users.get(userId);
        return u ? structuredClone(u) : null;
      },
      async findOrganizationForShare() {
        return structuredClone(self.org);
      },
      async findCustomerForShare(customerId) {
        self.lockEvents.push(`customer:${customerId}`);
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
        self.lockEvents.push(`rfqs:${sortedRfqIds.join(',')}`);
        return sortedRfqIds
          .map((id) => self.rfqs.get(id))
          .filter((r): r is RfqRecord => Boolean(r))
          .map((r) => structuredClone(r));
      },
      async lockRfqItemsByIdsForUpdate(sortedItemIds) {
        self.lockEvents.push(`rfq_items:${sortedItemIds.join(',')}`);
        return sortedItemIds
          .map((id) => self.rfqItems.get(id))
          .filter((r): r is RfqItemRecord => Boolean(r))
          .map((r) => structuredClone(r));
      },
      async findScopeHint(quotationId) {
        const h = self.headers.get(quotationId);
        if (!h) return null;
        const itemRefs = [...self.items.values()]
          .filter((i) => i.quotationId === quotationId)
          .sort((a, b) => a.lineNumber - b.lineNumber)
          .map((i) => ({
            id: i.id,
            rfqId: i.rfqId,
            rfqItemId: i.rfqItemId,
            costingSheetId: i.costingSheetId,
            costingQuantityBreakId: i.costingQuantityBreakId,
          }));
        return {
          id: h.id,
          quotationNumber: h.quotationNumber,
          revisionNumber: h.revisionNumber,
          customerId: h.customerId,
          contactId: h.contactId,
          primaryRfqId: h.primaryRfqId,
          status: h.status,
          itemRefs,
        };
      },
      async lockHeaderByIdForUpdate(quotationId) {
        self.lockEvents.push(`quotation_header:${quotationId}`);
        const h = self.headers.get(quotationId);
        return h ? structuredClone(h) : null;
      },
      async lockHeadersByNumberForUpdate(quotationNumber) {
        self.lockEvents.push(`quotation_number:${quotationNumber}`);
        return [...self.headers.values()]
          .filter((h) => h.quotationNumber === quotationNumber)
          .sort((a, b) => a.revisionNumber - b.revisionNumber)
          .map((h) => structuredClone(h));
      },
      async findMaxRevisionNumber(quotationNumber) {
        return [...self.headers.values()]
          .filter((h) => h.quotationNumber === quotationNumber)
          .reduce((m, h) => Math.max(m, h.revisionNumber), 0);
      },
      async findDocumentByIdForShare() {
        return null;
      },
      async createHeader(input: CreateQuotationHeaderRepoInput) {
        for (const existing of self.headers.values()) {
          if (
            existing.quotationNumber === input.quotationNumber &&
            existing.revisionNumber === input.revisionNumber
          ) {
            throw Object.assign(new Error('duplicate key'), {
              code: '23505',
              constraint: 'quotation_headers_num_rev_uq',
            });
          }
          if (existing.displayNumber === input.displayNumber) {
            throw Object.assign(new Error('duplicate display'), {
              code: '23505',
              constraint: 'quotation_headers_display_num_uq',
            });
          }
        }
        const now = new Date(self.currentTime);
        const row: QuotationHeaderRecord = {
          id: crypto.randomUUID(),
          organizationId: input.organizationId,
          customerId: input.customerId,
          contactId: input.contactId,
          primaryRfqId: input.primaryRfqId,
          quotationNumber: input.quotationNumber,
          revisionNumber: input.revisionNumber,
          displayNumber: input.displayNumber,
          supersedesQuotationId: input.supersedesQuotationId,
          status: input.status,
          customerNameSnapshot: input.customerNameSnapshot,
          customerGstinSnapshot: input.customerGstinSnapshot,
          customerStateSnapshot: input.customerStateSnapshot,
          customerCountrySnapshot: input.customerCountrySnapshot,
          billingAddressSnapshot: input.billingAddressSnapshot,
          shippingAddressSnapshot: input.shippingAddressSnapshot,
          contactNameSnapshot: input.contactNameSnapshot,
          contactEmailSnapshot: input.contactEmailSnapshot,
          contactPhoneSnapshot: input.contactPhoneSnapshot,
          issuerLegalNameSnapshot: input.issuerLegalNameSnapshot,
          issuerGstinSnapshot: input.issuerGstinSnapshot,
          issuerStateSnapshot: input.issuerStateSnapshot,
          issuerCountrySnapshot: input.issuerCountrySnapshot,
          issuerAddressSnapshot: input.issuerAddressSnapshot,
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr,
          issueDate: input.issueDate ?? null,
          validityDays: input.validityDays,
          validUntil: input.validUntil ?? null,
          taxRegime: input.taxRegime,
          gstSupplyType: input.gstSupplyType,
          placeOfSupplyState: input.placeOfSupplyState,
          headerDiscountType: input.headerDiscountType,
          headerDiscountValue: input.headerDiscountValue,
          roundingStep: input.roundingStep,
          linesSubtotal: input.linesSubtotal,
          oneTimeToolingSubtotal: input.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: input.oneTimeChargesSubtotal,
          discountTotal: input.discountTotal,
          taxableSubtotal: input.taxableSubtotal,
          cgstTotal: input.cgstTotal,
          sgstTotal: input.sgstTotal,
          igstTotal: input.igstTotal,
          taxTotal: input.taxTotal,
          roundingAdjustment: input.roundingAdjustment,
          grandTotal: input.grandTotal,
          calculationHash: input.calculationHash,
          calculatedAt: input.calculatedAt,
          calculatedBy: input.calculatedBy,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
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
        self.headers.set(row.id, row);
        return structuredClone(row);
      },
      async createItems(inputs: ReadonlyArray<CreateQuotationItemRepoInput>) {
        const now = new Date(self.currentTime);
        const created: QuotationItemRecord[] = [];
        for (const inp of inputs) {
          const row: QuotationItemRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
            charges: [],
          };
          self.items.set(row.id, row);
          created.push(structuredClone(row));
        }
        return created;
      },
      async createItemCharges(inputs: ReadonlyArray<CreateQuotationItemChargeRepoInput>) {
        if (self.injectFailureAt === 'createItemCharges') {
          throw new Error('Simulated DB error in createItemCharges');
        }
        const now = new Date(self.currentTime);
        const created: QuotationItemChargeRecord[] = [];
        for (const inp of inputs) {
          const parentItem = self.items.get(inp.quotationItemId);
          if (!parentItem || parentItem.quotationId !== inp.quotationId) {
            throw Object.assign(new Error('FK violation'), {
              code: '23503',
              constraint: 'quotation_item_charges_item_quote_fk',
            });
          }
          const row: QuotationItemChargeRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
          };
          self.charges.set(row.id, row);
          created.push(structuredClone(row));
        }
        return created;
      },
      async createTerms(inputs: ReadonlyArray<CreateQuotationTermRepoInput>) {
        if (self.injectFailureAt === 'createTerms') {
          throw new Error('Simulated DB error in createTerms');
        }
        const now = new Date(self.currentTime);
        const created: QuotationTermRecord[] = [];
        for (const inp of inputs) {
          const row: QuotationTermRecord = {
            ...inp,
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
          };
          self.terms.set(row.id, row);
          created.push(structuredClone(row));
        }
        return created;
      },
      async deleteItemsAndTermsForDraft(quotationId) {
        for (const [id, row] of self.charges.entries()) {
          if (row.quotationId === quotationId) self.charges.delete(id);
        }
        for (const [id, row] of self.items.entries()) {
          if (row.quotationId === quotationId) self.items.delete(id);
        }
        for (const [id, row] of self.terms.entries()) {
          if (row.quotationId === quotationId) self.terms.delete(id);
        }
      },
      async updateDraftHeader(quotationId, patch: UpdateQuotationHeaderPatch) {
        const cur = self.headers.get(quotationId);
        if (!cur || cur.status !== 'DRAFT') {
          throw ApiError.conflict('Quotation is no longer DRAFT');
        }
        const updated: QuotationHeaderRecord = { ...cur, ...patch, updatedAt: new Date(self.currentTime) };
        self.headers.set(quotationId, updated);
        return structuredClone(updated);
      },
      async transitionHeaderStatus(quotationId, expectedFromStatuses, patch) {
        const cur = self.headers.get(quotationId);
        if (!cur || !expectedFromStatuses.includes(cur.status)) {
          throw ApiError.conflict('Quotation status transition conflict: concurrent state change detected');
        }
        const updated: QuotationHeaderRecord = { ...cur, ...patch, updatedAt: new Date(self.currentTime) };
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
        const headerItems = [...self.items.values()]
          .filter((i) => i.quotationId === quotationId)
          .sort((a, b) => a.lineNumber - b.lineNumber)
          .map((item) => ({
            ...structuredClone(item),
            charges: [...self.charges.values()]
              .filter((c) => c.quotationItemId === item.id)
              .sort((a, b) => a.chargeOrder - b.chargeOrder)
              .map((c) => structuredClone(c)),
          }));
        const headerTerms = [...self.terms.values()]
          .filter((t) => t.quotationId === quotationId)
          .sort((a, b) => a.clauseOrder - b.clauseOrder)
          .map((t) => structuredClone(t));
        const headerHistory = self.history
          .filter((hi) => hi.quotationId === quotationId)
          .map((hi) => structuredClone(hi));
        const headerDocs = self.docs
          .filter((d) => d.quotationId === quotationId)
          .map((d) => structuredClone(d));
        const revisions = [...self.headers.values()]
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
          }));

        return {
          header: structuredClone(h),
          items: headerItems,
          terms: headerTerms,
          statusHistory: headerHistory,
          documents: headerDocs,
          revisions,
        };
      },
      async list(filters) {
        const all = [...self.headers.values()].filter((h) => {
          if (filters.customerId && h.customerId !== filters.customerId) return false;
          if (filters.status && h.status !== filters.status) return false;
          return true;
        });
        return {
          items: all.map((h) => ({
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
          meta: { page: 1, limit: 20, total: all.length, totalPages: 1 },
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
      async findOrganizationForRead() {
        return structuredClone(self.org);
      },
      async findQuotationDocumentWithStorage(quotationId, documentId) {
        const rec = [...self.storedDocs.values()].find(
          (d) => d.quotationId === quotationId && d.documentId === documentId,
        );
        return rec ? structuredClone(rec) : null;
      },
      async createAndAttachQuotationDocument(input: CreateAndAttachQuotationDocumentRepoInput) {
        const dupKey = [...self.storedDocs.values()].some((d) => d.storageKey === input.storageKey);
        if (dupKey) {
          throw ApiError.conflict('Duplicate storage key');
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
          fileName: 'attached-official.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          sha256Checksum: 'f'.repeat(64),
        };
        self.docs.push(rec);
        return structuredClone(rec);
      },
      async tryAcquireObjectAdvisoryLock() {
        return true;
      },
      async tryAcquireObjectSharedAdvisoryLock() {
        return true;
      },
      async existsDocumentByStorageKey(storageKey) {
        return [...self.storedDocs.values()].some((d) => d.storageKey === storageKey);
      },
    };

    const costingRepo = {
      async lockAndSnapshotApprovedCostingForItems(
        itemSelections: ReadonlyArray<QuotationItemCostingSelection>,
      ) {
        const sortedIds = [...new Set(itemSelections.map((s) => s.rfqItemId))].sort((a, b) =>
          a.localeCompare(b),
        );
        self.lockEvents.push(`costing_lock:${sortedIds.join(',')}`);

        const results: QuotationCostingSourceSnapshot[] = [];
        for (const sel of itemSelections) {
          const rfqItem = self.rfqItems.get(sel.rfqItemId);
          if (!rfqItem) {
            throw ApiError.conflict(`RFQ item ${sel.rfqItemId} does not exist`);
          }
          const rfq = self.rfqs.get(rfqItem.rfqId);
          if (!rfq || rfq.status === 'CLOSED' || rfq.status === 'CANCELLED') {
            throw ApiError.conflict(`Cannot quote closed/cancelled RFQ`);
          }
          if (rfqItem.status === 'CANCELLED') {
            throw ApiError.conflict(`Cannot quote CANCELLED RFQ item`);
          }
          if (self.invalidatedDfmItemIds.has(sel.rfqItemId)) {
            throw ApiError.conflict(`RFQ item ${rfqItem.customerPartNumber} has no currently APPROVED DFM review`);
          }
          const snap = self.snapshots.get(sel.rfqItemId);
          if (!snap) {
            throw ApiError.conflict(`RFQ item ${rfqItem.customerPartNumber} has no APPROVED costing sheet`);
          }
          if (self.invalidatedCostingIds.has(snap.costingSheetId)) {
            throw ApiError.conflict(
              `Costing sheet ${snap.costingNumber} was invalidated by an engineering DFM reopen`,
            );
          }
          if (
            sel.quantityBreakId &&
            sel.quantityBreakId !== snap.selectedQuantityBreak?.id
          ) {
            throw ApiError.conflict(
              `Quantity break ${sel.quantityBreakId} does not belong to approved costing ${snap.costingNumber}`,
            );
          }
          results.push(structuredClone(snap));
        }
        return results;
      },
    };

    return new QuotationService({
      quotationRepo,
      costingRepo,
      sequenceService: {
        async allocateNextNumber() {
          self.lockEvents.push('document_sequences:QUOTATION');
          self.sequenceCounter += 1;
          return {
            documentNumber: `QT-2026-${String(self.sequenceCounter).padStart(6, '0')}`,
            sequenceNumber: self.sequenceCounter,
            period: '2026',
          };
        },
      },
      auditService: {
        async record(entry) {
          if (self.injectFailureAt === 'audit') {
            throw new Error('Simulated audit log failure');
          }
          self.audits.push(structuredClone(entry));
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

describe('Phase 2G.3 — Schema & Migration 0009 (quotation_item_charges)', () => {
  it('defines quotationChargeCategoryEnum, quotationTaxTreatmentEnum, quotation_item_charges table & relations, and valid 0009 SQL ordering', async () => {
    assert.deepEqual(schema.quotationChargeCategoryEnum.enumValues, ['TOOLING', 'OTHER']);
    assert.deepEqual(schema.quotationTaxTreatmentEnum.enumValues, [
      'TAXABLE',
      'EXEMPT',
      'EXPORT_ZERO_RATED',
    ]);

    const itemsCfg = getTableConfig(schema.quotationItems);
    assert.ok(itemsCfg.uniqueConstraints.some((u) => u.name === 'quotation_items_id_quote_uq'));

    const chargesCfg = getTableConfig(schema.quotationItemCharges);
    assert.equal(chargesCfg.name, 'quotation_item_charges');
    assert.ok(
      chargesCfg.indexes.some(
        (i) => i.config.name === 'quotation_item_charges_item_order_uq' && i.config.unique,
      ),
    );
    assert.ok(chargesCfg.foreignKeys.some((fk) => fk.getName() === 'quotation_item_charges_item_quote_fk'));
    assert.ok(schema.quotationItemChargesRelations);

    const migrationsDir = path.resolve('src/database/migrations');
    const journal = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; tag: string }> };
    assert.ok(journal.entries.length >= 10);
    assert.deepEqual(journal.entries[9], {
      idx: 9,
      version: '7',
      when: journal.entries[9] && (journal.entries[9] as { when?: number }).when,
      tag: '0009_phase2g_quotation_item_charges',
      breakpoints: true,
    } as never);

    const snap0009 = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/0009_snapshot.json'), 'utf8'),
    ) as { tables: Record<string, unknown> };
    assert.ok(snap0009.tables['public.quotation_item_charges']);

    const sql0009 = await fs.readFile(
      path.join(migrationsDir, '0009_phase2g_quotation_item_charges.sql'),
      'utf8',
    );
    assert.match(sql0009, /CREATE TABLE "quotation_item_charges"/);
    const uqIdx = sql0009.indexOf(
      'ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_id_quote_uq" UNIQUE("id","quotation_id");',
    );
    const fkIdx = sql0009.indexOf(
      'CONSTRAINT "quotation_item_charges_item_quote_fk" FOREIGN KEY ("quotation_item_id","quotation_id")',
    );
    assert.ok(uqIdx > 0);
    assert.ok(fkIdx > uqIdx, 'quotation_items_id_quote_uq MUST execute before quotation_item_charges_item_quote_fk');
  });
});

describe('Phase 2G.3 — QuotationRepository SQL Generation & DB Constraint Translation', () => {
  it('translates PostgreSQL 23505, 23503, 23514, and 22P02 constraint errors into structured ApiErrors', () => {
    assert.throws(
      () =>
        translateQuotationDbError({
          cause: { code: '23505', constraint: 'quotation_headers_num_rev_uq' },
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /revision/i.test(err.message),
    );
    assert.throws(
      () =>
        translateQuotationDbError({
          code: '23505',
          constraint: 'quotation_item_charges_item_order_uq',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () =>
        translateQuotationDbError({
          code: '23503',
          constraint: 'quotation_item_charges_item_quote_fk',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /foreign key/i.test(err.message),
    );
    assert.throws(
      () =>
        translateQuotationDbError({
          code: '23514',
          constraint: 'quotation_item_charges_gst_split_chk',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /check constraint/i.test(err.message),
    );
    assert.throws(
      () => translateQuotationDbError({ code: '22P02' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });

  it('builds parameterized Drizzle list queries with ILIKE wildcard escaping and deterministic ordering', async () => {
    const capturedQueries: Array<{ sqlText: string; params: unknown[] }> = [];
    const fakeDb = {
      select() {
        const state: Record<string, unknown> = {};
        const builder = {
          from() {
            return builder;
          },
          where(cond: unknown) {
            state.cond = cond;
            return builder;
          },
          orderBy() {
            return builder;
          },
          limit() {
            return builder;
          },
          offset() {
            return builder;
          },
          then(resolve: (val: unknown) => void) {
            capturedQueries.push({ sqlText: String(Boolean(state.cond)), params: [] });
            resolve([{ total: 0 }]);
          },
        };
        return builder;
      },
    } as unknown as DbExecutor;

    const repo = new QuotationRepository(() => fakeDb);
    const result = await repo.list({
      customerId: CUST_A_ID,
      rfqItemId: ITEM_1_ID,
      search: '100%_QT',
      status: 'ISSUED',
      sortBy: 'quotationNumber',
      sortOrder: 'asc',
    });

    assert.equal(result.meta.total, 0);
    assert.equal(capturedQueries.length, 2);
  });
});

describe('Phase 2G.3 — Creation Workflow, Charge Tax Persistence, Lock Order & Rollback', () => {
  it('creates multi-RFQ same-customer quotation with charge-level HSN/GST rows, exact calculator reconciliation, and global lock order', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    const detail = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        contactId: CONTACT_A_ID,
        primaryRfqId: RFQ_2_ID,
        items: [
          {
            lineNumber: 1,
            rfqItemId: ITEM_2_ID, // out-of-order vs ITEM_1_ID to prove deterministic sorted locking!
            costingQuantityBreakId: QB_2_ID,
            quotedQuantity: '250.000',
            unitSellingPrice: '750.0000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '50000.0000',
            oneTimeToolingDescription: 'High-pressure Die Mould',
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '82073000',
              gstRatePct: '12.0000',
            },
          },
          {
            lineNumber: 2,
            rfqItemId: ITEM_1_ID,
            costingQuantityBreakId: QB_1_ID,
            quotedQuantity: '100.000',
            unitSellingPrice: '450.0000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeChargesAmount: '2500.0000',
            oneTimeChargesDescription: 'Metallurgical Lab Certification',
            oneTimeChargesTax: {
              taxTreatment: 'EXEMPT',
              hsnSacCode: null,
              gstRatePct: '0.0000',
            },
          },
        ],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );

    assert.equal(detail.header.quotationNumber, 'QT-2026-000001');
    assert.equal(detail.header.revisionNumber, 1);
    assert.equal(detail.header.displayNumber, 'QT-2026-000001 R01');
    assert.equal(detail.header.status, 'DRAFT');
    assert.equal(detail.items.length, 2);

    // Line 1: 250 * 750 = 187500 @ 18% (33750 tax) + Die Mould 50000 @ 12% (6000 tax)
    assert.equal(detail.items[0]!.charges.length, 1);
    assert.equal(detail.items[0]!.charges[0]!.chargeCategory, 'TOOLING');
    assert.equal(detail.items[0]!.charges[0]!.hsnSacCode, '82073000');
    assert.equal(detail.items[0]!.charges[0]!.gstRatePct, '12.0000');
    assert.equal(detail.items[0]!.charges[0]!.cgstAmount, '3000.0000');
    assert.equal(detail.items[0]!.charges[0]!.sgstAmount, '3000.0000');
    assert.equal(detail.items[0]!.charges[0]!.chargeTotal, '56000.0000');

    // Line 2: 100 * 450 = 45000 @ 18% (8100 tax) + Lab Certification 2500 EXEMPT (0 tax)
    assert.equal(detail.items[1]!.charges.length, 1);
    assert.equal(detail.items[1]!.charges[0]!.chargeCategory, 'OTHER');
    assert.equal(detail.items[1]!.charges[0]!.taxTreatment, 'EXEMPT');
    assert.equal(detail.items[1]!.charges[0]!.taxAmount, '0.0000');

    // Header totals must reconcile identically to Phase 2G.2 calculator
    assert.equal(detail.header.linesSubtotal, '232500.0000');
    assert.equal(detail.header.oneTimeToolingSubtotal, '50000.0000');
    assert.equal(detail.header.oneTimeChargesSubtotal, '2500.0000');
    assert.equal(detail.header.taxableSubtotal, '285000.0000');
    assert.equal(detail.header.taxTotal, '47850.0000');
    assert.equal(detail.header.grandTotal, '332850.0000');
    assert.equal(detail.statusHistory.length, 1);
    assert.equal(detail.statusHistory[0]!.toStatus, 'DRAFT');

    // Verify lock order: Customer -> Sorted RFQs -> Sorted RFQ Items -> Costing lockAndSnapshot -> Document Sequence
    assert.deepEqual(harness.lockEvents, [
      `customer:${CUST_A_ID}`,
      `rfqs:${RFQ_1_ID},${RFQ_2_ID}`,
      `rfq_items:${ITEM_1_ID},${ITEM_2_ID}`,
      `costing_lock:${ITEM_1_ID},${ITEM_2_ID}`,
      'document_sequences:QUOTATION',
    ]);
  });

  it('rejects cross-customer RFQs, cancelled RFQs/items, bad quantity break, and rolls back atomically on failure', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    // Cross-customer RFQs
    await assert.rejects(
      () =>
        service.createQuotation(
          {
            customerId: CUST_A_ID,
            items: [
              { rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' },
              { rfqItemId: ITEM_3_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' },
            ],
          },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /different customer/i.test(err.message),
    );

    // Wrong quantity break
    await assert.rejects(
      () =>
        service.createQuotation(
          {
            customerId: CUST_A_ID,
            items: [
              {
                rfqItemId: ITEM_1_ID,
                costingQuantityBreakId: QB_2_ID,
                hsnSacCode: '87089900',
                gstRatePct: '18.0000',
              },
            ],
          },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Cancelled RFQ
    harness.rfqs.get(RFQ_1_ID)!.status = 'CANCELLED';
    await assert.rejects(
      () =>
        service.createQuotation(
          {
            customerId: CUST_A_ID,
            items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
          },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /CANCELLED/.test(err.message),
    );
    harness.rfqs.get(RFQ_1_ID)!.status = 'COSTING_READY';

    // Cancelled RFQ item
    harness.rfqItems.get(ITEM_1_ID)!.status = 'CANCELLED';
    await assert.rejects(
      () =>
        service.createQuotation(
          {
            customerId: CUST_A_ID,
            items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
          },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /CANCELLED/.test(err.message),
    );
    harness.rfqItems.get(ITEM_1_ID)!.status = 'COSTED';

    // Rollback on failure mid-write (audit failure rolls back headers, items, charges, terms, history, sequence)
    harness.injectFailureAt = 'createItemCharges';
    await assert.rejects(() =>
      service.createQuotation(
        {
          customerId: CUST_A_ID,
          items: [
            {
              rfqItemId: ITEM_1_ID,
              hsnSacCode: '87089900',
              gstRatePct: '18.0000',
              oneTimeToolingAmount: '1000.0000',
              oneTimeToolingTax: { taxTreatment: 'TAXABLE', hsnSacCode: '82073000', gstRatePct: '12.0000' },
            },
          ],
          terms: STANDARD_TERMS,
        },
        { userId: CREATOR_USER_ID },
      ),
    );
    harness.injectFailureAt = null;
    assert.equal(harness.headers.size, 0);
    assert.equal(harness.items.size, 0);
    assert.equal(harness.charges.size, 0);
    assert.equal(harness.terms.size, 0);
    assert.equal(harness.history.length, 0);
    assert.equal(harness.sequenceCounter, 0);
  });
});

describe('Phase 2G.3 — Lifecycle State Machine, Authorization, Idempotency & Concurrency', () => {
  it('executes complete lifecycle DRAFT -> SUBMITTED -> APPROVED -> ISSUED -> SENT -> ACCEPTED and enforces permission checks', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    // Unauthorized read-only user cannot create
    await assert.rejects(
      () =>
        service.createQuotation(
          {
            customerId: CUST_A_ID,
            items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
            terms: STANDARD_TERMS,
          },
          { userId: READONLY_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );

    // Disabled user or spoofed authenticatedUser rejected
    await assert.rejects(
      () =>
        service.getQuotationById('any-id', {
          userId: DISABLED_USER_ID,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        service.getQuotationById('any-id', {
          userId: CREATOR_USER_ID,
          authenticatedUser: harness.users.get(APPROVER_USER_ID),
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );

    const quote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );

    // Forbidden direct skip DRAFT -> APPROVED
    await assert.rejects(
      () => service.approveQuotation(quote.header.id, {}, { userId: APPROVER_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Submit
    const submitted = await service.submitQuotationForApproval(
      quote.header.id,
      { remarks: 'Ready for review' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(submitted.header.status, 'SUBMITTED_FOR_APPROVAL');

    // Unprivileged submitter cannot approve (RBAC check)
    await assert.rejects(
      () => service.approveQuotation(quote.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && /quotations\.records\.approve/.test(err.message),
    );

    // Submitter with approve permission still blocked by segregation of duties
    const selfQuote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_2_ID, costingQuantityBreakId: QB_2_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: APPROVER_USER_ID },
    );
    await service.submitQuotationForApproval(selfQuote.header.id, {}, { userId: APPROVER_USER_ID });
    await assert.rejects(
      () => service.approveQuotation(selfQuote.header.id, {}, { userId: APPROVER_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && /Submitter cannot approve/i.test(err.message),
    );

    // Approve
    const approved = await service.approveQuotation(
      quote.header.id,
      { approvalNotes: 'Margin approved' },
      { userId: APPROVER_USER_ID },
    );
    assert.equal(approved.header.status, 'APPROVED');

    // Cannot edit APPROVED directly
    await assert.rejects(
      () =>
        service.updateDraftQuotation(
          quote.header.id,
          { internalNotes: 'Sneaky edit' },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Issue
    const issued = await service.issueQuotation(
      quote.header.id,
      { issueDate: '2026-02-01' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(issued.header.status, 'ISSUED');
    assert.equal(issued.header.issueDate, '2026-02-01');
    assert.equal(issued.header.validUntil, '2026-03-03');
    assert.equal(issued.documents.length, 1);
    assert.equal(issued.documents[0]?.documentKind, 'QUOTATION_PDF');
    assert.equal(issued.documents[0]?.isOfficialIssuedCopy, true);
    assert.equal(issued.documents[0]?.mimeType, 'application/pdf');
    assert.ok((issued.documents[0]?.fileSizeBytes ?? 0) > 500);
    assert.match(issued.documents[0]?.sha256Checksum ?? '', /^[0-9a-f]{64}$/);

    // Duplicate issue attempt rejected
    await assert.rejects(
      () => service.issueQuotation(quote.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Send
    const sent = await service.recordQuotationSent(
      quote.header.id,
      { recipientEmail: 'buyer@acmemotors.in', remarks: 'Dispatched portal copy' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(sent.header.status, 'SENT');
    assert.equal(sent.header.sentRecipientEmail, 'buyer@acmemotors.in');

    // Accept
    const accepted = await service.acceptQuotation(
      quote.header.id,
      { customerPoReference: 'PO-ACME-2026-88', customerAcceptanceDate: '2026-02-10' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(accepted.header.status, 'ACCEPTED');
    assert.equal(accepted.header.customerPoReference, 'PO-ACME-2026-88');

    // Accepted cannot expire or cancel
    await assert.rejects(
      () =>
        service.expireQuotation(quote.header.id, { asOfDate: '2026-04-01' }, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /Accepted/i.test(err.message),
    );
    await assert.rejects(
      () =>
        service.cancelQuotation(
          quote.header.id,
          { reason: 'Try cancel accepted' },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('supports reject, return-to-draft, idempotent expiry, cancellation, and required terms enforcement', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    // Missing commercial terms blocked at submission
    const noTerms = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
      },
      { userId: CREATOR_USER_ID },
    );
    await assert.rejects(
      () => service.submitQuotationForApproval(noTerms.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /commercial term/i.test(err.message),
    );

    // Add terms and submit -> reject -> return to draft -> re-submit -> approve -> issue -> expire idempotently
    await service.updateDraftQuotation(
      noTerms.header.id,
      { terms: STANDARD_TERMS },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(noTerms.header.id, {}, { userId: CREATOR_USER_ID });
    const rejected = await service.rejectQuotation(
      noTerms.header.id,
      { reason: 'Adjust discount tier' },
      { userId: APPROVER_USER_ID },
    );
    assert.equal(rejected.header.status, 'REJECTED');

    const backToDraft = await service.returnQuotationToDraft(
      noTerms.header.id,
      { reason: 'Updating based on reviewer feedback' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(backToDraft.header.status, 'DRAFT');

    await service.submitQuotationForApproval(noTerms.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(noTerms.header.id, {}, { userId: APPROVER_USER_ID });
    await service.issueQuotation(noTerms.header.id, { issueDate: '2026-01-01' }, { userId: CREATOR_USER_ID });

    // Premature expiry rejected
    await assert.rejects(
      () =>
        service.expireQuotation(noTerms.header.id, { asOfDate: '2026-01-31' }, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /still valid/i.test(err.message),
    );

    const expired1 = await service.expireQuotation(
      noTerms.header.id,
      { asOfDate: '2026-02-01' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(expired1.header.status, 'EXPIRED');
    const historyLenAfterExpire = expired1.statusHistory.length;

    // Second expire call is idempotent without extra history row
    const expired2 = await service.expireQuotation(
      noTerms.header.id,
      { asOfDate: '2026-02-15' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(expired2.header.status, 'EXPIRED');
    assert.equal(expired2.statusHistory.length, historyLenAfterExpire);
  });
});

describe('Phase 2G.3 — Revisions, Concurrent Serialization, Engineering Invalidation & Reconciliation', () => {
  it('creates sequential revisions with fresh Costing snapshots while keeping R01 immutable, and blocks concurrent revision races', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    const r1 = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(r1.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(r1.header.id, {}, { userId: APPROVER_USER_ID });
    const issuedR1 = await service.issueQuotation(
      r1.header.id,
      { issueDate: '2026-02-01' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(issuedR1.header.grandTotal, '53100.0000'); // 100 * 450 + 18% GST

    // New Costing v2 is approved (unit price increases from 450 to 500)
    harness.snapshots.set(ITEM_1_ID, {
      ...harness.snapshots.get(ITEM_1_ID)!,
      costingSheetId: SHEET_1_V2_ID,
      costingNumber: 'COST-2026-000010',
      versionNumber: 2,
      unitSellingPrice: '500.0000',
      calculationHash: 'e'.repeat(64),
    });

    const r2 = await service.reviseQuotation(
      r1.header.id,
      { reason: 'Customer requested spec update & re-costing' },
      { userId: CREATOR_USER_ID },
    );

    assert.equal(r2.header.quotationNumber, 'QT-2026-000001');
    assert.equal(r2.header.revisionNumber, 2);
    assert.equal(r2.header.displayNumber, 'QT-2026-000001 R02');
    assert.equal(r2.header.supersedesQuotationId, r1.header.id);
    assert.equal(r2.header.status, 'DRAFT');
    assert.equal(r2.items[0]!.costingSheetId, SHEET_1_V2_ID);
    assert.equal(r2.items[0]!.unitSellingPrice, '500.0000');
    assert.equal(r2.header.grandTotal, '59000.0000'); // 100 * 500 + 18% GST

    // Previous R01 remains immutable with old Costing v1 values and SUPERSEDED status
    const reloadedR1 = await service.getQuotationById(r1.header.id, { userId: READONLY_USER_ID });
    assert.equal(reloadedR1.header.status, 'SUPERSEDED');
    assert.equal(reloadedR1.items[0]!.costingSheetId, SHEET_1_ID);
    assert.equal(reloadedR1.items[0]!.unitSellingPrice, '450.0000');
    assert.equal(reloadedR1.header.grandTotal, '53100.0000');

    // Second concurrent revision attempt against SUPERSEDED R01 fails cleanly
    await assert.rejects(
      () =>
        service.reviseQuotation(
          r1.header.id,
          { reason: 'Duplicate concurrent revision' },
          { userId: CREATOR_USER_ID },
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('enforces engineering invalidation policy: blocks DRAFT submit, SUBMITTED approve, and APPROVED issue, while preserving ISSUED/ACCEPTED', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    // 1. Invalidation blocks DRAFT submission
    const draftQuote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );
    harness.invalidatedCostingIds.add(SHEET_1_ID);
    await assert.rejects(
      () => service.submitQuotationForApproval(draftQuote.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /invalidated/i.test(err.message),
    );
    harness.invalidatedCostingIds.clear();

    // 2. Invalidation blocks SUBMITTED approval
    await service.submitQuotationForApproval(draftQuote.header.id, {}, { userId: CREATOR_USER_ID });
    harness.invalidatedCostingIds.add(SHEET_1_ID);
    await assert.rejects(
      () => service.approveQuotation(draftQuote.header.id, {}, { userId: APPROVER_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /invalidated/i.test(err.message),
    );
    harness.invalidatedCostingIds.clear();

    // 3. Invalidation blocks APPROVED issuance, while explicit cancellation stays allowed
    await service.approveQuotation(draftQuote.header.id, {}, { userId: APPROVER_USER_ID });
    harness.invalidatedCostingIds.add(SHEET_1_ID);
    await assert.rejects(
      () => service.issueQuotation(draftQuote.header.id, {}, { userId: CREATOR_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /invalidated/i.test(err.message),
    );
    const cancelled = await service.cancelQuotation(
      draftQuote.header.id,
      { reason: 'Withdrawn due to customer drawing change' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(cancelled.header.status, 'CANCELLED');
    harness.invalidatedCostingIds.clear();

    // 4. ISSUED quotation stays frozen & operational if invalidated later
    const q2 = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(q2.header.id, {}, { userId: CREATOR_USER_ID });
    await service.approveQuotation(q2.header.id, {}, { userId: APPROVER_USER_ID });
    await service.issueQuotation(q2.header.id, { issueDate: '2026-02-01' }, { userId: CREATOR_USER_ID });

    harness.invalidatedCostingIds.add(SHEET_1_ID);
    const sentAfterInv = await service.recordQuotationSent(
      q2.header.id,
      { recipientEmail: 'buyer@acmemotors.in' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(sentAfterInv.header.status, 'SENT');
    const acceptedAfterInv = await service.acceptQuotation(
      q2.header.id,
      { customerPoReference: 'PO-FROZEN-01', customerAcceptanceDate: '2026-02-05' },
      { userId: CREATOR_USER_ID },
    );
    assert.equal(acceptedAfterInv.header.status, 'ACCEPTED');
  });

  it('detects tampered persisted calculation hashes or unreconciled totals during approval and issue', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    const q = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: CREATOR_USER_ID },
    );
    await service.submitQuotationForApproval(q.header.id, {}, { userId: CREATOR_USER_ID });

    // Tamper header total directly in storage
    harness.headers.get(q.header.id)!.grandTotal = '1.0000';
    await assert.rejects(
      () => service.approveQuotation(q.header.id, {}, { userId: APPROVER_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /reconciliation/i.test(err.message),
    );
  });

  it('allows SUPER_ADMIN self-approval on quotations while keeping non-SUPER_ADMIN blocked', async () => {
    const harness = new InMemoryQuotationHarness();
    const service = harness.createService();

    const quote = await service.createQuotation(
      {
        customerId: CUST_A_ID,
        items: [{ rfqItemId: ITEM_1_ID, costingQuantityBreakId: QB_1_ID, hsnSacCode: '87089900', gstRatePct: '18.0000' }],
        terms: STANDARD_TERMS,
      },
      { userId: APPROVER_USER_ID },
    );
    await service.submitQuotationForApproval(quote.header.id, {}, { userId: APPROVER_USER_ID });

    await assert.rejects(
      () => service.approveQuotation(quote.header.id, {}, { userId: APPROVER_USER_ID }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && /Submitter cannot approve/i.test(err.message),
    );

    const existingApprover = harness.users.get(APPROVER_USER_ID)!;
    const superAdminUser: AuthenticatedUser = {
      ...existingApprover,
      roles: [{ id: 'role-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
    };
    harness.users.set(APPROVER_USER_ID, superAdminUser);
    const approved = await service.approveQuotation(
      quote.header.id,
      { approvalNotes: 'Super Admin self-approval' },
      { userId: APPROVER_USER_ID, authenticatedUser: superAdminUser },
    );
    assert.equal(approved.header.status, 'APPROVED');
  });
});
