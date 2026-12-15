import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import express from 'express';
import type { DatabaseTransaction } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { calculateQuotation } from '../modules/quotations/quotation.calculator.js';
import { calculateSalesOrderTotals } from '../modules/sales-orders/salesOrder.calculator.js';
import { createSalesOrderController } from '../modules/sales-orders/salesOrder.controller.js';
import { createSalesOrderRoutes } from '../modules/sales-orders/salesOrder.routes.js';
import { SalesOrderService } from '../modules/sales-orders/salesOrder.service.js';
import type {
  AcceptedQuotationConversionSource,
  SalesOrderAmendmentRecord,
  SalesOrderDeliveryScheduleRecord,
  SalesOrderDetailRecord,
  SalesOrderDocumentRecord,
  SalesOrderDocumentStoredRecord,
  SalesOrderHeaderRecord,
  SalesOrderItemChargeRecord,
  SalesOrderItemRowRecord,
  SalesOrderRepositoryContract,
  SalesOrderRevisionRecord,
  SalesOrderStatusHistoryRecord,
} from '../modules/sales-orders/salesOrder.repository.js';
import type { StorageProvider } from '../modules/documents/storage/storageProvider.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

const mockTx = {} as DatabaseTransaction;
const runTx = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => fn(mockTx);

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG_ID = '11111111-1111-4111-8111-222222222222';
const CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-999999999999';
const CONTACT_ID = '33333333-3333-4333-8333-333333333333';
const QUOTATION_ID = '44444444-4444-4444-8444-444444444444';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const RFQ_ITEM_1_ID = '66666666-6666-4666-8666-666666666661';
const RFQ_ITEM_2_ID = '66666666-6666-4666-8666-666666666662';
const QUOTE_ITEM_1_ID = '77777777-7777-4777-8777-777777777771';
const QUOTE_ITEM_2_ID = '77777777-7777-4777-8777-777777777772';
const Q_CHARGE_1_ID = '88888888-8888-4888-8888-888888888881';
const CREATOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const APPROVER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const CONFIRMER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const READONLY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';

function makeUser(id: string, permissions: string[], roleCode = 'CUSTOM'): AuthenticatedUser {
  return {
    id,
    email: `${roleCode.toLowerCase()}@rollamo.in`,
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: `role-${id}`, code: roleCode, name: roleCode }],
    permissions,
  };
}

const ALL_SO_CREATOR_PERMS = [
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
];

const creatorUser = makeUser(CREATOR_ID, ALL_SO_CREATOR_PERMS, 'SO_COMMERCIAL');
const approverUser = makeUser(
  APPROVER_ID,
  ['sales_orders.records.read', 'sales_orders.records.approve'],
  'SO_APPROVER',
);
const confirmerUser = makeUser(
  CONFIRMER_ID,
  [
    'sales_orders.records.read',
    'sales_orders.records.confirm',
    'sales_orders.records.hold',
    'sales_orders.records.cancel',
    'sales_orders.documents.read',
  ],
  'SO_CONFIRMER',
);
const readonlyUser = makeUser(READONLY_ID, ['sales_orders.records.read'], 'READONLY');

function createInMemoryStorage(): StorageProvider {
  const objects = new Map<string, Buffer>();
  const markers = new Set<string>();
  return {
    providerName: 'local',
    generateStorageKey() {
      return `so/${crypto.randomUUID()}`;
    },
    async createTempFile() {
      throw new Error('Not needed in unit test');
    },
    async createPendingMarker(key: string) {
      markers.add(key);
    },
    async removePendingMarker(key: string) {
      markers.delete(key);
    },
    async putStream(key: string, readable: Readable) {
      const chunks: Buffer[] = [];
      for await (const c of readable) {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      }
      const buf = Buffer.concat(chunks);
      objects.set(key, buf);
      return {
        storageProvider: 'local' as const,
        storageKey: key,
        fileSizeBytes: buf.length,
        sha256Checksum: crypto.createHash('sha256').update(buf).digest('hex'),
      };
    },
    async promoteTempFile() {
      throw new Error('Not needed in unit test');
    },
    async openVerifiedObjectStream(
      key: string,
      expectedSha256: string,
      expectedSizeBytes: number,
    ) {
      const buf = objects.get(key);
      if (!buf) return { status: 'missing' as const };
      const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
      if (actualSha !== expectedSha256 || buf.length !== expectedSizeBytes) {
        return {
          status: 'mismatch' as const,
          actualChecksum: actualSha,
          actualSizeBytes: buf.length,
        };
      }
      return {
        status: 'ok' as const,
        stream: Readable.from(buf),
        closeHandle: async () => {},
      };
    },
    async deleteObject(key: string) {
      return objects.delete(key);
    },
    async exists(key: string) {
      return objects.has(key);
    },
    async readPrefix() {
      return Buffer.alloc(0);
    },
  } as unknown as StorageProvider;
}

function createMockHarness(options: {
  quotationStatus?: string;
  quotationCustomerId?: string;
  hasOfficialPdf?: boolean;
  quotationOrgId?: string;
  allowSelfApproval?: boolean;
} = {}) {
  const users = new Map<string, AuthenticatedUser>([
    [CREATOR_ID, creatorUser],
    [APPROVER_ID, approverUser],
    [CONFIRMER_ID, confirmerUser],
    [READONLY_ID, readonlyUser],
  ]);

  const quoteCalcInput = {
    organizationId: options.quotationOrgId ?? ORG_ID,
    customerId: options.quotationCustomerId ?? CUSTOMER_ID,
    customerNameSnapshot: 'Acme Motors Pvt. Ltd.',
    customerGstinSnapshot: '24AAACA9999E1Z1',
    customerStateSnapshot: 'Gujarat',
    customerCountrySnapshot: 'India',
    issuerLegalNameSnapshot: 'Rollamo Die & Tool Pvt. Ltd.',
    issuerGstinSnapshot: '24AABCR1234E1Z5',
    issuerStateSnapshot: 'Gujarat',
    issuerCountrySnapshot: 'India',
    currencyCode: 'INR',
    exchangeRateToInr: '1.000000',
    taxRegime: 'GST' as const,
    gstSupplyType: 'INTRA_STATE' as const,
    placeOfSupplyState: 'Gujarat',
    headerDiscountType: 'PERCENTAGE' as const,
    headerDiscountValue: '5.0000',
    roundingStep: '0.0100',
    lines: [
      {
        lineNumber: 1,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_1_ID,
        costingSheetId: '99999999-9999-4999-8999-999999999991',
        costingQuantityBreakId: null,
        quotedQuantity: '100.000',
        unitSellingPrice: '500.0000',
        lineDiscountPct: '10.0000',
        hsnSacCode: '87089900',
        gstRatePct: '18.0000',
        taxTreatment: 'TAXABLE' as const,
        oneTimeToolingAmount: '25000.0000',
        oneTimeToolingTax: {
          taxTreatment: 'TAXABLE' as const,
          hsnSacCode: '82073000',
          gstRatePct: '18.0000',
          discountEligible: false,
        },
        oneTimeChargesAmount: '0.0000',
        oneTimeChargesTax: null,
        costingSnapshot: {
          costingSheetId: '99999999-9999-4999-8999-999999999991',
          costingNumber: 'COST-2026-000001',
          versionNumber: 1,
          customerId: CUSTOMER_ID,
          rfqId: RFQ_ID,
          rfqNumber: 'RFQ-2026-000001',
          rfqItemId: RFQ_ITEM_1_ID,
          lineNumber: 1,
          customerPartNumber: 'ACM-DIE-001',
          partName: 'Progressive Stamping Die',
          frozenDescription: 'Hardened D2 Progressive Tool',
          dfmReviewId: '99999999-9999-4999-8999-999999999981',
          dfmNumber: 'DFM-2026-000001',
          drawingRevisionId: null,
          drawingRevisionCode: 'REV-A',
          isEngineeringValid: true as const,
          selectedQuantityBreak: {
            id: '99999999-9999-4999-8999-999999999971',
            tierOrder: 1,
            minQty: '50.000',
            maxQty: '250.000',
            referenceQty: '100.000',
            isPrimaryRfqTier: true,
            sellingPricePerUnit: '500.0000',
            effectiveMarginPct: '20.0000',
            totalTierReferenceValue: '50000.0000',
          },
          referenceQuantity: '100.000',
          unitOfMeasure: 'NOS',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          unitSellingPrice: '500.0000',
          totalReferenceSellingValue: '50000.0000',
          effectiveMarginPct: '20.0000',
          oneTimeToolingTotal: '25000.0000',
          oneTimeChargesTotal: '0.0000',
          validityDays: 30,
          paymentTerms: 'Net 30',
          deliveryTerms: 'Ex-Works',
          leadTimeDays: 30,
          assumptions: null,
          approvedBy: APPROVER_ID,
          approvedAt: new Date('2026-06-01T00:00:00Z'),
          calculationHash: 'c'.repeat(64),
          formulaVersion: '1.0.0',
          engineVersion: '2F.1.0',
        },
      },
      {
        lineNumber: 2,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_2_ID,
        costingSheetId: '99999999-9999-4999-8999-999999999992',
        costingQuantityBreakId: null,
        quotedQuantity: '50.000',
        unitSellingPrice: '200.0000',
        lineDiscountPct: '0.0000',
        hsnSacCode: '87089900',
        gstRatePct: '18.0000',
        taxTreatment: 'TAXABLE' as const,
        oneTimeToolingAmount: '0.0000',
        oneTimeToolingTax: null,
        oneTimeChargesAmount: '0.0000',
        oneTimeChargesTax: null,
        costingSnapshot: {
          costingSheetId: '99999999-9999-4999-8999-999999999992',
          costingNumber: 'COST-2026-000002',
          versionNumber: 1,
          customerId: CUSTOMER_ID,
          rfqId: RFQ_ID,
          rfqNumber: 'RFQ-2026-000001',
          rfqItemId: RFQ_ITEM_2_ID,
          lineNumber: 2,
          customerPartNumber: 'ACM-PLT-002',
          partName: 'Stripper Plate',
          frozenDescription: 'Precision Ground Stripper',
          dfmReviewId: '99999999-9999-4999-8999-999999999982',
          dfmNumber: 'DFM-2026-000002',
          drawingRevisionId: null,
          drawingRevisionCode: 'REV-B',
          isEngineeringValid: true as const,
          selectedQuantityBreak: null,
          referenceQuantity: '50.000',
          unitOfMeasure: 'NOS',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          unitSellingPrice: '200.0000',
          totalReferenceSellingValue: '10000.0000',
          effectiveMarginPct: '20.0000',
          oneTimeToolingTotal: '0.0000',
          oneTimeChargesTotal: '0.0000',
          validityDays: 30,
          paymentTerms: 'Net 30',
          deliveryTerms: 'Ex-Works',
          leadTimeDays: 15,
          assumptions: null,
          approvedBy: APPROVER_ID,
          approvedAt: new Date('2026-06-01T00:00:00Z'),
          calculationHash: 'd'.repeat(64),
          formulaVersion: '1.0.0',
          engineVersion: '2F.1.0',
        },
      },
    ],
  };

  const quoteCalc = calculateQuotation(quoteCalcInput);

  const quotationSource: AcceptedQuotationConversionSource = {
    header: {
      id: QUOTATION_ID,
      organizationId: options.quotationOrgId ?? ORG_ID,
      customerId: options.quotationCustomerId ?? CUSTOMER_ID,
      contactId: CONTACT_ID,
      primaryRfqId: RFQ_ID,
      quotationNumber: 'QT-2026-000001',
      revisionNumber: 1,
      displayNumber: 'QT-2026-000001 R01',
      supersedesQuotationId: null,
      status: (options.quotationStatus ?? 'ACCEPTED') as any,
      customerNameSnapshot: 'Acme Motors Pvt. Ltd.',
      customerGstinSnapshot: '24AAACA9999E1Z1',
      customerStateSnapshot: 'Gujarat',
      customerCountrySnapshot: 'India',
      billingAddressSnapshot: {
        address: 'Plot 12, GIDC',
        city: 'Ahmedabad',
        state: 'Gujarat',
        country: 'India',
        postalCode: '382110',
      },
      shippingAddressSnapshot: {
        address: 'Gate 2, Plant B',
        city: 'Ahmedabad',
        state: 'Gujarat',
        country: 'India',
        postalCode: '382110',
      },
      contactNameSnapshot: 'Rajesh Patel',
      contactEmailSnapshot: 'rajesh@acme.in',
      contactPhoneSnapshot: '+91-9898000001',
      issuerLegalNameSnapshot: 'Rollamo Die & Tool Pvt. Ltd.',
      issuerGstinSnapshot: '24AABCR1234E1Z5',
      issuerStateSnapshot: 'Gujarat',
      issuerCountrySnapshot: 'India',
      issuerAddressSnapshot: null,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      issueDate: '2026-06-10',
      validityDays: 30,
      validUntil: '2026-07-10',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      headerDiscountType: 'PERCENTAGE',
      headerDiscountValue: '5.0000',
      roundingStep: '0.0100',
      linesSubtotal: quoteCalc.header.linesSubtotal,
      oneTimeToolingSubtotal: quoteCalc.header.oneTimeToolingSubtotal,
      oneTimeChargesSubtotal: quoteCalc.header.oneTimeChargesSubtotal,
      discountTotal: quoteCalc.header.discountTotal,
      taxableSubtotal: quoteCalc.header.taxableSubtotal,
      cgstTotal: quoteCalc.header.cgstTotal,
      sgstTotal: quoteCalc.header.sgstTotal,
      igstTotal: quoteCalc.header.igstTotal,
      taxTotal: quoteCalc.header.taxTotal,
      roundingAdjustment: quoteCalc.header.roundingAdjustment,
      grandTotal: quoteCalc.header.grandTotal,
      calculationHash: quoteCalc.calculationHash,
      calculatedAt: new Date(),
      calculatedBy: CREATOR_ID,
      createdBy: CREATOR_ID,
      updatedBy: CREATOR_ID,
      submittedBy: CREATOR_ID,
      submittedAt: new Date(),
      approvedBy: APPROVER_ID,
      approvedAt: new Date(),
      approvalNotes: null,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      issuedBy: CREATOR_ID,
      issuedAt: new Date(),
      sentBy: CREATOR_ID,
      sentAt: new Date(),
      sentRecipientEmail: 'rajesh@acme.in',
      sentRemarks: null,
      acceptedBy: CREATOR_ID,
      acceptedAt: new Date(),
      customerPoReference: 'ACME-PO-2026-01',
      customerAcceptanceDate: '2026-06-12',
      acceptanceRemarks: null,
      cancelledBy: null,
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      supersededBy: null,
      supersededAt: null,
      revisionReason: null,
      internalNotes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    items: [
      {
        id: QUOTE_ITEM_1_ID,
        quotationId: QUOTATION_ID,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_1_ID,
        costingSheetId: '99999999-9999-4999-8999-999999999991',
        costingQuantityBreakId: null,
        dfmReviewId: '99999999-9999-4999-8999-999999999981',
        drawingRevisionId: null,
        lineNumber: 1,
        customerPartNumber: 'ACM-DIE-001',
        partName: 'Progressive Stamping Die',
        frozenDescription: 'Hardened D2 Progressive Tool',
        drawingReference: 'DWG-001',
        drawingRevisionCode: 'REV-A',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-000001',
        sourceCostingNumber: 'COST-2026-000001',
        sourceCostingVersion: 1,
        sourceReferenceQty: '100.000',
        sourceCalculationHash: 'c'.repeat(64),
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '2F.1.0',
        sourceApprovedBy: APPROVER_ID,
        sourceApprovedAt: new Date(),
        quotedQuantity: '100.000',
        unitSellingPrice: '500.0000',
        lineDiscountPct: '10.0000',
        oneTimeToolingAmount: '25000.0000',
        oneTimeChargesAmount: '0.0000',
        hsnSacCode: '87089900',
        gstRatePct: '18.0000',
        taxableAmount: quoteCalc.lines[0]!.taxableAmount,
        taxAmount: quoteCalc.lines[0]!.taxAmount,
        lineTotal: quoteCalc.lines[0]!.lineTotal,
        commercialNotes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: QUOTE_ITEM_2_ID,
        quotationId: QUOTATION_ID,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_2_ID,
        costingSheetId: '99999999-9999-4999-8999-999999999992',
        costingQuantityBreakId: null,
        dfmReviewId: '99999999-9999-4999-8999-999999999982',
        drawingRevisionId: null,
        lineNumber: 2,
        customerPartNumber: 'ACM-PLT-002',
        partName: 'Stripper Plate',
        frozenDescription: 'Precision Ground Stripper',
        drawingReference: 'DWG-002',
        drawingRevisionCode: 'REV-B',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-000002',
        sourceCostingNumber: 'COST-2026-000002',
        sourceCostingVersion: 1,
        sourceReferenceQty: '50.000',
        sourceCalculationHash: 'd'.repeat(64),
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '2F.1.0',
        sourceApprovedBy: APPROVER_ID,
        sourceApprovedAt: new Date(),
        quotedQuantity: '50.000',
        unitSellingPrice: '200.0000',
        lineDiscountPct: '0.0000',
        oneTimeToolingAmount: '0.0000',
        oneTimeChargesAmount: '0.0000',
        hsnSacCode: '87089900',
        gstRatePct: '18.0000',
        taxableAmount: quoteCalc.lines[1]!.taxableAmount,
        taxAmount: quoteCalc.lines[1]!.taxAmount,
        lineTotal: quoteCalc.lines[1]!.lineTotal,
        commercialNotes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    charges: [
      {
        id: Q_CHARGE_1_ID,
        quotationId: QUOTATION_ID,
        quotationItemId: QUOTE_ITEM_1_ID,
        chargeOrder: 1,
        chargeCategory: 'TOOLING',
        description: 'Progressive Tooling Setup',
        amount: '25000.0000',
        hsnSacCode: '82073000',
        taxTreatment: 'TAXABLE',
        gstRatePct: '18.0000',
        discountEligible: false,
        allocatedHeaderDiscount: '0.0000',
        taxableAmount: '25000.0000',
        cgstAmount: '2250.0000',
        sgstAmount: '2250.0000',
        igstAmount: '0.0000',
        taxAmount: '4500.0000',
        chargeTotal: '29500.0000',
        createdAt: new Date(),
      },
    ],
    terms: [
      {
        id: 'term-1',
        quotationId: QUOTATION_ID,
        clauseOrder: 1,
        category: 'PAYMENT',
        title: 'Payment',
        body: '50% advance, 50% prior to dispatch',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'term-2',
        quotationId: QUOTATION_ID,
        clauseOrder: 2,
        category: 'DELIVERY',
        title: 'Delivery',
        body: 'Ex-Works Vadodara',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    hasActiveOfficialIssuedPdf: options.hasOfficialPdf ?? true,
  };

  const headers = new Map<string, SalesOrderHeaderRecord>();
  const items: SalesOrderItemRowRecord[] = [];
  const itemCharges: SalesOrderItemChargeRecord[] = [];
  const schedules: SalesOrderDeliveryScheduleRecord[] = [];
  const terms: Array<{
    id: string;
    salesOrderId: string;
    clauseOrder: number;
    category: any;
    title: string;
    body: string;
    createdAt: Date;
    updatedAt: Date;
  }> = [];
  const amendments: SalesOrderAmendmentRecord[] = [];
  const revisions: SalesOrderRevisionRecord[] = [];
  const statusHistory: SalesOrderStatusHistoryRecord[] = [];
  const docs: Array<SalesOrderDocumentStoredRecord> = [];
  const audits: any[] = [];
  let seqNum = 1;

  const repo: SalesOrderRepositoryContract = {
    findAuthorizedUserById: async (userId) => users.get(userId) ?? null,
    findOrganizationForShare: async () => ({
      id: ORG_ID,
      name: 'Rollamo Die & Tool',
      legalName: 'Rollamo Die & Tool Pvt. Ltd.',
      code: 'ROLLAMO',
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
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
    findOrganizationForRead: async () => ({
      id: ORG_ID,
      name: 'Rollamo Die & Tool',
      legalName: 'Rollamo Die & Tool Pvt. Ltd.',
      code: 'ROLLAMO',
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
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
    findCustomerForShare: async (customerId) =>
      customerId === CUSTOMER_ID
        ? {
            id: CUSTOMER_ID,
            customerCode: 'CUST-001',
            name: 'Acme Motors Pvt. Ltd.',
            legalName: 'Acme Motors Pvt. Ltd.',
            gstin: '24AAACA9999E1Z1',
            billingAddress: 'Plot 12, GIDC',
            billingCity: 'Ahmedabad',
            billingState: 'Gujarat',
            billingCountry: 'India',
            billingPostalCode: '382110',
            shippingAddress: 'Gate 2, Plant B',
            shippingCity: 'Ahmedabad',
            shippingState: 'Gujarat',
            shippingCountry: 'India',
            shippingPostalCode: '382110',
            currency: 'INR',
            paymentTerms: 'Net 30',
            isActive: true,
          }
        : null,
    findContactForShare: async (customerId, contactId) =>
      customerId === CUSTOMER_ID && contactId === CONTACT_ID
        ? {
            id: CONTACT_ID,
            customerId: CUSTOMER_ID,
            name: 'Rajesh Patel',
            email: 'rajesh@acme.in',
            phone: '+91-9898000001',
            isActive: true,
          }
        : null,
    findDocumentByIdForShare: async () => null,
    lockQuotationHeaderByIdForUpdate: async (qId) =>
      qId === QUOTATION_ID ? quotationSource.header : null,
    loadAcceptedQuotationSourceForShare: async (qId) =>
      qId === QUOTATION_ID ? quotationSource : null,
    findActiveConversionUsageByQuotation: async (qId, excludeId) => {
      const convertedQtyByQuotationItemId = new Map<string, string>();
      const billedChargeIds = new Set<string>();
      let consumedDiscountCents = 0n;
      for (const item of items) {
        const hdr = headers.get(item.salesOrderId);
        if (!hdr || hdr.quotationId !== qId || hdr.status === 'CANCELLED' || hdr.id === excludeId)
          continue;
        const prev = Number(convertedQtyByQuotationItemId.get(item.quotationItemId) ?? '0');
        convertedQtyByQuotationItemId.set(
          item.quotationItemId,
          (prev + Number(item.orderedQuantity)).toFixed(3),
        );
      }
      for (const ch of itemCharges) {
        const hdr = headers.get(ch.salesOrderId);
        if (!hdr || hdr.quotationId !== qId || hdr.status === 'CANCELLED' || hdr.id === excludeId)
          continue;
        billedChargeIds.add(ch.quotationItemChargeId);
      }
      for (const hdr of headers.values()) {
        if (hdr.quotationId === qId && hdr.status !== 'CANCELLED' && hdr.id !== excludeId) {
          consumedDiscountCents += BigInt(Math.round(Number(hdr.discountTotal) * 10000));
        }
      }
      return {
        convertedQtyByQuotationItemId,
        billedChargeIds,
        consumedFixedHeaderDiscount: (Number(consumedDiscountCents) / 10000).toFixed(4),
      };
    },
    findScopeHint: async (soId) => {
      const h = headers.get(soId);
      if (!h) return null;
      return {
        id: h.id,
        organizationId: h.organizationId,
        customerId: h.customerId,
        quotationId: h.quotationId,
        status: h.status,
        currentRevisionNumber: h.currentRevisionNumber,
      };
    },
    lockHeaderByIdForUpdate: async (soId) => headers.get(soId) ?? null,
    lockItemsByOrderIdForUpdate: async (soId) => items.filter((i) => i.salesOrderId === soId),
    lockSchedulesByItemIdForUpdate: async (soId, itemId) =>
      schedules.filter((s) => s.salesOrderId === soId && s.salesOrderItemId === itemId),
    createHeader: async (input) => {
      // Customer PO uniqueness per non-cancelled order
      if (input.customerPoNumber) {
        const norm = input.customerPoNumber.trim().toLowerCase();
        for (const h of headers.values()) {
          if (
            h.organizationId === input.organizationId &&
            h.customerId === input.customerId &&
            h.status !== 'CANCELLED' &&
            h.customerPoNumber?.trim().toLowerCase() === norm
          ) {
            throw ApiError.conflict(
              'An active sales order already exists with this Customer PO number for the customer',
            );
          }
        }
      }
      const row: SalesOrderHeaderRecord = {
        id: crypto.randomUUID(),
        ...(input as any),
        currentRevisionNumber: input.currentRevisionNumber ?? 1,
        status: (input.status ?? 'DRAFT') as any,
        preHoldStatus: (input.preHoldStatus ?? null) as any,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      headers.set(row.id, row);
      return row;
    },
    createItems: async (rows) => {
      const created = rows.map((r) => ({
        id: crypto.randomUUID(),
        fulfilledQuantity: '0.000',
        ...(r as any),
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      items.push(...created);
      return created;
    },
    createItemCharges: async (rows) => {
      const created = rows.map((r) => ({
        id: crypto.randomUUID(),
        ...(r as any),
        createdAt: new Date(),
      }));
      itemCharges.push(...created);
      return created;
    },
    createTerms: async (rows) => {
      const created = rows.map((r) => ({
        id: crypto.randomUUID(),
        ...(r as any),
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      terms.push(...created);
      return created;
    },
    createSchedules: async (rows) => {
      const created = rows.map((r) => ({
        id: crypto.randomUUID(),
        dispatchedQuantity: '0.000',
        status: 'PENDING',
        ...(r as any),
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      schedules.push(...created);
      return created;
    },
    updateDraftHeader: async (soId, patch) => {
      const cur = headers.get(soId)!;
      const next = { ...cur, ...patch, updatedAt: new Date() } as SalesOrderHeaderRecord;
      headers.set(soId, next);
      return next;
    },
    updateItemRow: async (itemId, patch) => {
      const idx = items.findIndex((i) => i.id === itemId);
      items[idx] = { ...items[idx]!, ...patch } as SalesOrderItemRowRecord;
      return items[idx]!;
    },
    updateItemChargeRow: async (chId, patch) => {
      const idx = itemCharges.findIndex((c) => c.id === chId);
      if (idx >= 0) itemCharges[idx] = { ...itemCharges[idx]!, ...patch } as any;
    },
    updateScheduleRow: async (schId, patch) => {
      const idx = schedules.findIndex((s) => s.id === schId);
      schedules[idx] = { ...schedules[idx]!, ...patch } as SalesOrderDeliveryScheduleRecord;
      return schedules[idx]!;
    },
    deleteSchedulesNotIn: async (itemId, keepIds) => {
      const keep = new Set(keepIds);
      for (let i = schedules.length - 1; i >= 0; i--) {
        if (schedules[i]!.salesOrderItemId === itemId && !keep.has(schedules[i]!.id)) {
          schedules.splice(i, 1);
        }
      }
    },
    transitionHeaderStatus: async (soId, allowedFrom, patch) => {
      const cur = headers.get(soId)!;
      if (!allowedFrom.includes(cur.status)) {
        throw ApiError.conflict('Sales order status changed concurrently; transition rejected');
      }
      const next = { ...cur, ...patch, updatedAt: new Date() } as SalesOrderHeaderRecord;
      headers.set(soId, next);
      return next;
    },
    setAmendmentContextOnTx: async () => {},
    createAmendment: async (input) => {
      if (
        amendments.some(
          (a) => a.salesOrderId === input.salesOrderId && a.status === 'PENDING_APPROVAL',
        )
      ) {
        throw ApiError.conflict('An amendment request is already pending approval for this sales order');
      }
      const row: SalesOrderAmendmentRecord = {
        id: crypto.randomUUID(),
        status: 'PENDING_APPROVAL',
        requestedAt: new Date(),
        reviewedBy: null,
        reviewedAt: null,
        reviewNotes: null,
        ...(input as any),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      amendments.push(row);
      return row;
    },
    findAmendmentByIdForUpdate: async (soId, amId) =>
      amendments.find((a) => a.salesOrderId === soId && a.id === amId) ?? null,
    updateAmendmentDecision: async (amId, patch) => {
      const idx = amendments.findIndex((a) => a.id === amId);
      amendments[idx] = { ...amendments[idx]!, ...patch };
      return amendments[idx]!;
    },
    insertRevisionSnapshot: async (input) => {
      const row: SalesOrderRevisionRecord = {
        id: crypto.randomUUID(),
        ...(input as any),
        createdAt: new Date(),
      };
      revisions.push(row);
      return row;
    },
    appendStatusHistory: async (input) => {
      const row: SalesOrderStatusHistoryRecord = {
        id: crypto.randomUUID(),
        ...(input as any),
        createdAt: new Date(),
      };
      statusHistory.push(row);
      return row;
    },
    listRevisions: async (soId) => revisions.filter((r) => r.salesOrderId === soId),
    listStatusHistory: async (soId) => statusHistory.filter((h) => h.salesOrderId === soId),
    listAmendments: async (soId) => amendments.filter((a) => a.salesOrderId === soId),
    listDocuments: async (soId) =>
      docs.filter((d) => d.salesOrderId === soId && d.isActive && d.deletedAt === null),
    hasActiveCustomerPoDocument: async (soId) =>
      docs.some(
        (d) =>
          d.salesOrderId === soId &&
          d.documentKind === 'CUSTOMER_PO' &&
          d.isActive &&
          d.deletedAt === null,
      ),
    findSalesOrderDocumentWithStorage: async (soId, docId) =>
      docs.find((d) => d.salesOrderId === soId && d.documentId === docId) ?? null,
    createAndAttachDocument: async (input) => {
      const documentId = crypto.randomUUID();
      const row: SalesOrderDocumentStoredRecord = {
        id: crypto.randomUUID(),
        salesOrderId: input.salesOrderId,
        documentId,
        documentKind: input.documentKind,
        revisionNumber: input.revisionNumber,
        uploadedAt: input.uploadedAt,
        uploadedBy: input.uploadedBy,
        isOfficialConfirmation: input.isOfficialConfirmation,
        remarks: input.remarks ?? null,
        createdAt: new Date(),
        fileName: input.originalFilename,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Checksum: input.sha256Checksum,
        isActive: true,
        storageProvider: input.storageProvider,
        storageKey: input.storageKey,
        deletedAt: null,
      };
      docs.push(row);
      return row;
    },
    softDeleteDocument: async (soId, docId, _by, at) => {
      const idx = docs.findIndex((d) => d.salesOrderId === soId && d.documentId === docId);
      if (idx >= 0) {
        docs[idx] = { ...docs[idx]!, isActive: false, deletedAt: at };
      }
    },
    tryAcquireObjectAdvisoryLock: async () => true,
    tryAcquireObjectSharedAdvisoryLock: async () => true,
    existsDocumentByStorageKey: async (key) => docs.some((d) => d.storageKey === key),
    findById: async (soId): Promise<SalesOrderDetailRecord | null> => {
      const h = headers.get(soId);
      if (!h) return null;
      const soItems = items
        .filter((i) => i.salesOrderId === soId)
        .map((i) => ({
          ...i,
          charges: itemCharges.filter((c) => c.salesOrderItemId === i.id),
          deliverySchedules: schedules.filter((s) => s.salesOrderItemId === i.id),
        }));
      return {
        header: h,
        items: soItems,
        deliverySchedules: schedules.filter((s) => s.salesOrderId === soId),
        terms: terms.filter((t) => t.salesOrderId === soId),
        amendments: amendments.filter((a) => a.salesOrderId === soId),
        revisions: revisions.filter((r) => r.salesOrderId === soId),
        statusHistory: statusHistory.filter((s) => s.salesOrderId === soId),
        documents: docs.filter((d) => d.salesOrderId === soId && d.isActive && d.deletedAt === null),
      };
    },
    list: async (filters, orgId) => {
      const matching = [...headers.values()].filter((h) => {
        if (orgId && h.organizationId !== orgId) return false;
        if (filters.status && h.status !== filters.status) return false;
        if (filters.customerId && h.customerId !== filters.customerId) return false;
        return true;
      });
      return {
        items: matching.map((h) => ({
          id: h.id,
          organizationId: h.organizationId,
          customerId: h.customerId,
          quotationId: h.quotationId,
          salesOrderNumber: h.salesOrderNumber,
          currentRevisionNumber: h.currentRevisionNumber,
          displayNumber: h.displayNumber,
          status: h.status,
          customerPoNumber: h.customerPoNumber,
          customerPoDate: h.customerPoDate,
          customerNameSnapshot: h.customerNameSnapshot,
          quotationDisplayNumberSnapshot: h.quotationDisplayNumberSnapshot,
          currencyCode: h.currencyCode,
          grandTotal: h.grandTotal,
          orderDate: h.orderDate,
          requestedDeliveryDate: h.requestedDeliveryDate,
          committedDeliveryDate: h.committedDeliveryDate,
          createdAt: h.createdAt,
          updatedAt: h.updatedAt,
        })),
        meta: { page: 1, limit: filters.limit, total: matching.length, totalPages: 1 },
      };
    },
  };

  const storage = createInMemoryStorage();
  const service = new SalesOrderService({
    salesOrderRepo: repo,
    sequenceService: {
      allocateNextNumber: async () => {
        const n = seqNum++;
        return {
          documentNumber: `SO-2026-${String(n).padStart(6, '0')}`,
          sequenceNumber: n,
          period: '2026',
        };
      },
    },
    auditService: {
      record: async (entry) => {
        audits.push(entry);
        return entry as any;
      },
    },
    storageProvider: storage,
    storageProviders: { local: storage },
    runTx,
    allowSelfApproval: options.allowSelfApproval ?? false,
  });

  return { service, storage, quoteCalc, audits, items, schedules, headers, docs, users };
}

describe('Phase 2P.1 — Sales Order Drizzle Schema, Migration SQL & RBAC Isolation', () => {
  it('defines all normalized sales order tables, enums, indexes, and zero Product Master/Inventory FKs', async () => {
    const tables = [
      ['sales_order_headers', schema.salesOrderHeaders],
      ['sales_order_items', schema.salesOrderItems],
      ['sales_order_item_charges', schema.salesOrderItemCharges],
      ['sales_order_delivery_schedules', schema.salesOrderDeliverySchedules],
      ['sales_order_terms', schema.salesOrderTerms],
      ['sales_order_amendments', schema.salesOrderAmendments],
      ['sales_order_revisions', schema.salesOrderRevisions],
      ['sales_order_status_history', schema.salesOrderStatusHistory],
      ['sales_order_documents', schema.salesOrderDocuments],
    ] as const;

    for (const [name, tbl] of tables) {
      assert.equal(getTableConfig(tbl).name, name);
    }

    const headerIndexes = getTableConfig(schema.salesOrderHeaders).indexes.map((i) => i.config.name);
    assert.ok(headerIndexes.includes('sales_order_headers_number_uq'));
    assert.ok(headerIndexes.includes('sales_order_headers_org_cust_po_uq'));

    const sqlPath = path.resolve('src/database/migrations/0012_phase2p_sales_orders.sql');
    const sql0011 = await fs.readFile(sqlPath, 'utf8');
    assert.ok(sql0011.includes('trg_guard_sales_order_header_immutability'));
    assert.ok(sql0011.includes('trg_guard_sales_order_revisions_append_only'));
    assert.ok(sql0011.includes('trg_guard_sales_order_status_history_append_only'));
    assert.ok(sql0011.includes('trg_guard_sales_order_item_conversion_quota'));
    assert.ok(sql0011.includes('trg_guard_sales_order_schedules_integrity'));

    for (const forbidden of [
      'product_id',
      'inventory_items',
      'warehouse',
      'stock_ledger',
      'production_orders',
    ]) {
      assert.equal(sql0011.toLowerCase().includes(forbidden), false, `Must not contain ${forbidden}`);
    }
  });

  it('registers all 14 granular sales_orders permissions and protects sensitive lifecycle permissions', () => {
    const keys = INITIAL_PERMISSIONS.filter((p) => p.module === 'sales_orders')
      .map((p) => p.key)
      .sort();

    assert.deepEqual(keys, [
      'sales_orders.delivery_schedules.manage',
      'sales_orders.delivery_schedules.read',
      'sales_orders.documents.delete',
      'sales_orders.documents.read',
      'sales_orders.documents.upload',
      'sales_orders.records.amend',
      'sales_orders.records.approve',
      'sales_orders.records.cancel',
      'sales_orders.records.confirm',
      'sales_orders.records.create',
      'sales_orders.records.hold',
      'sales_orders.records.read',
      'sales_orders.records.submit',
      'sales_orders.records.update',
    ]);

    const sensitive = [
      'sales_orders.records.submit',
      'sales_orders.records.confirm',
      'sales_orders.records.hold',
      'sales_orders.records.cancel',
      'sales_orders.records.amend',
      'sales_orders.documents.delete',
    ];
    for (const role of INITIAL_ROLES) {
      if (role.code === 'SUPER_ADMIN') continue;
      for (const sKey of sensitive) {
        assert.equal(
          role.permissionKeys.includes(sKey),
          false,
          `Role ${role.code} must not auto-receive sensitive key ${sKey}`,
        );
      }
    }
  });
});

describe('Phase 2P.2 — Sales Order Calculator & Quotation Snapshot Parity', () => {
  it('matches accepted quotation financial totals identically on full conversion', () => {
    const { quoteCalc } = createMockHarness();
    const soCalc = calculateSalesOrderTotals({
      organizationId: ORG_ID,
      customerId: CUSTOMER_ID,
      quotationId: QUOTATION_ID,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Gujarat',
      headerDiscountType: 'PERCENTAGE',
      headerDiscountValue: '5.0000',
      roundingStep: '0.0100',
      lines: [
        {
          lineNumber: 1,
          quotationItemId: QUOTE_ITEM_1_ID,
          rfqId: RFQ_ID,
          rfqItemId: RFQ_ITEM_1_ID,
          orderedQuantity: '100.000',
          unitSellingPrice: '500.0000',
          lineDiscountPct: '10.0000',
          hsnSacCode: '87089900',
          taxTreatment: 'TAXABLE',
          gstRatePct: '18.0000',
          charges: [
            {
              quotationItemChargeId: Q_CHARGE_1_ID,
              chargeOrder: 1,
              chargeCategory: 'TOOLING',
              description: 'Progressive Tooling Setup',
              amount: '25000.0000',
              hsnSacCode: '82073000',
              taxTreatment: 'TAXABLE',
              gstRatePct: '18.0000',
              discountEligible: false,
            },
          ],
        },
        {
          lineNumber: 2,
          quotationItemId: QUOTE_ITEM_2_ID,
          rfqId: RFQ_ID,
          rfqItemId: RFQ_ITEM_2_ID,
          orderedQuantity: '50.000',
          unitSellingPrice: '200.0000',
          lineDiscountPct: '0.0000',
          hsnSacCode: '87089900',
          taxTreatment: 'TAXABLE',
          gstRatePct: '18.0000',
          charges: [],
        },
      ],
    });

    assert.equal(soCalc.header.linesSubtotal, quoteCalc.header.linesSubtotal);
    assert.equal(soCalc.header.oneTimeToolingSubtotal, quoteCalc.header.oneTimeToolingSubtotal);
    assert.equal(soCalc.header.discountTotal, quoteCalc.header.discountTotal);
    assert.equal(soCalc.header.taxableSubtotal, quoteCalc.header.taxableSubtotal);
    assert.equal(soCalc.header.cgstTotal, quoteCalc.header.cgstTotal);
    assert.equal(soCalc.header.sgstTotal, quoteCalc.header.sgstTotal);
    assert.equal(soCalc.header.igstTotal, quoteCalc.header.igstTotal);
    assert.equal(soCalc.header.taxTotal, quoteCalc.header.taxTotal);
    assert.equal(soCalc.header.grandTotal, quoteCalc.header.grandTotal);
  });
});

describe('Phase 2P.3 — Conversion Integrity, Lifecycle, Schedules, Amendments & Documents', () => {
  it('converts accepted quotation 1:1 preserving frozen pricing and rejects invalid conversion attempts', async () => {
    const { service, quoteCalc } = createMockHarness();
    const created = await service.createSalesOrderFromQuotation(
      { customerId: CUSTOMER_ID, quotationId: QUOTATION_ID },
      { userId: creatorUser.id },
    );

    assert.equal(created.header.salesOrderNumber, 'SO-2026-000001');
    assert.equal(created.header.displayNumber, 'SO-2026-000001 R01');
    assert.equal(created.header.status, 'DRAFT');
    assert.equal(created.header.grandTotal, quoteCalc.header.grandTotal);
    assert.equal(created.items.length, 2);
    assert.equal(created.terms.length, 2);

    // Duplicate full conversion rejected
    await assert.rejects(
      () =>
        service.createSalesOrderFromQuotation(
          {
            customerId: CUSTOMER_ID,
            quotationId: QUOTATION_ID,
            customerPoNumber: 'ACME-PO-DUPLICATE',
          },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Customer mismatch rejected
    await assert.rejects(
      () =>
        service.createSalesOrderFromQuotation(
          { customerId: OTHER_CUSTOMER_ID, quotationId: QUOTATION_ID },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Non-accepted quotation rejected
    const { service: draftQuoteSvc } = createMockHarness({ quotationStatus: 'ISSUED' });
    await assert.rejects(
      () =>
        draftQuoteSvc.createSalesOrderFromQuotation(
          { customerId: CUSTOMER_ID, quotationId: QUOTATION_ID },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Accepted quotation missing official issued PDF rejected
    const { service: noPdfSvc } = createMockHarness({ hasOfficialPdf: false });
    await assert.rejects(
      () =>
        noPdfSvc.createSalesOrderFromQuotation(
          { customerId: CUSTOMER_ID, quotationId: QUOTATION_ID },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Multi-organization isolation returns 404
    const { service: otherOrgSvc } = createMockHarness({ quotationOrgId: OTHER_ORG_ID });
    await assert.rejects(
      () =>
        otherOrgSvc.createSalesOrderFromQuotation(
          { customerId: CUSTOMER_ID, quotationId: QUOTATION_ID },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 404,
    );
  });

  it('supports partial item conversion without duplicating one-time tooling and releases quota on cancellation', async () => {
    const { service } = createMockHarness();

    const so1 = await service.createSalesOrderFromQuotation(
      {
        customerId: CUSTOMER_ID,
        quotationId: QUOTATION_ID,
        customerPoNumber: 'PO-PART-1',
        customerPoDate: '2026-06-12',
        items: [{ quotationItemId: QUOTE_ITEM_1_ID, orderedQuantity: '40.000' }],
      },
      { userId: creatorUser.id },
    );
    assert.equal(so1.items[0]?.orderedQuantity, '40.000');
    assert.equal(so1.items[0]?.charges.length, 1);

    // Trying 70 more exceeds 100
    await assert.rejects(
      () =>
        service.createSalesOrderFromQuotation(
          {
            customerId: CUSTOMER_ID,
            quotationId: QUOTATION_ID,
            customerPoNumber: 'PO-PART-ERR',
            customerPoDate: '2026-06-13',
            items: [{ quotationItemId: QUOTE_ITEM_1_ID, orderedQuantity: '70.000' }],
          },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Explicit includeOneTimeCharges: true when already billed rejects
    await assert.rejects(
      () =>
        service.createSalesOrderFromQuotation(
          {
            customerId: CUSTOMER_ID,
            quotationId: QUOTATION_ID,
            customerPoNumber: 'PO-PART-CHG-ERR',
            customerPoDate: '2026-06-13',
            items: [
              {
                quotationItemId: QUOTE_ITEM_1_ID,
                orderedQuantity: '60.000',
                includeOneTimeCharges: true,
              },
            ],
          },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Default call-off succeeds for remaining 60 without duplicating one-time tooling
    const so2 = await service.createSalesOrderFromQuotation(
      {
        customerId: CUSTOMER_ID,
        quotationId: QUOTATION_ID,
        customerPoNumber: 'PO-PART-2',
        customerPoDate: '2026-06-13',
        items: [{ quotationItemId: QUOTE_ITEM_1_ID, orderedQuantity: '60.000' }],
      },
      { userId: creatorUser.id },
    );
    assert.equal(so2.items[0]?.charges.length, 0);

    // Cancelling so2 releases its 60 back
    await service.cancelSalesOrder(
      so2.header.id,
      { reason: 'Customer rescheduled batch 2' },
      { userId: creatorUser.id },
    );

    const so3 = await service.createSalesOrderFromQuotation(
      {
        customerId: CUSTOMER_ID,
        quotationId: QUOTATION_ID,
        customerPoNumber: 'PO-PART-2', // Reusable after cancellation!
        customerPoDate: '2026-06-14',
        items: [{ quotationItemId: QUOTE_ITEM_1_ID, orderedQuantity: '60.000' }],
      },
      { userId: creatorUser.id },
    );
    assert.equal(so3.items[0]?.orderedQuantity, '60.000');
  });

  it('enforces full lifecycle, self-approval ban, Customer PO document requirement, schedules, and controlled amendments', async () => {
    const { service } = createMockHarness();

    const so = await service.createSalesOrderFromQuotation(
      {
        customerId: CUSTOMER_ID,
        quotationId: QUOTATION_ID,
        customerPoNumber: 'ACME-PO-900',
        customerPoDate: '2026-06-12',
      },
      { userId: creatorUser.id },
    );

    const item1 = so.items[0]!;

    // Cumulative schedule quantity cannot exceed orderedQuantity
    await assert.rejects(
      () =>
        service.manageItemDeliverySchedules(
          so.header.id,
          item1.id,
          {
            schedules: [
              {
                scheduleNumber: 1,
                scheduledQuantity: '70.000',
                requestedDeliveryDate: '2026-07-15',
              },
              {
                scheduleNumber: 2,
                scheduledQuantity: '40.000',
                requestedDeliveryDate: '2026-07-30',
              },
            ],
          },
          { userId: creatorUser.id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 400,
    );

    const updatedScheds = await service.manageItemDeliverySchedules(
      so.header.id,
      item1.id,
      {
        schedules: [
          {
            scheduleNumber: 1,
            scheduledQuantity: '60.000',
            requestedDeliveryDate: '2026-07-15',
          },
          {
            scheduleNumber: 2,
            scheduledQuantity: '40.000',
            requestedDeliveryDate: '2026-07-30',
          },
        ],
      },
      { userId: creatorUser.id },
    );
    assert.equal(updatedScheds.length, 2);

    // Cannot confirm directly from DRAFT
    await assert.rejects(
      () => service.confirmSalesOrder(so.header.id, {}, { userId: confirmerUser.id }),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Submit -> self-approval blocked even if creator temporarily given approve perm
    await service.submitSalesOrder(so.header.id, {}, { userId: creatorUser.id });
    await assert.rejects(
      () =>
        service.approveSalesOrder(
          so.header.id,
          {},
          { userId: makeUser(CREATOR_ID, ['sales_orders.records.approve']).id },
        ),
      (err) => err instanceof ApiError && err.statusCode === 403,
    );

    // Confirm blocked before internal approval
    await assert.rejects(
      () => service.confirmSalesOrder(so.header.id, {}, { userId: confirmerUser.id }),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Approve cleanly by distinct approver
    await service.approveSalesOrder(
      so.header.id,
      { approvalNotes: 'Margin and PO verified' },
      { userId: approverUser.id },
    );

    // Confirm blocked before uploading CUSTOMER_PO document
    await assert.rejects(
      () => service.confirmSalesOrder(so.header.id, {}, { userId: confirmerUser.id }),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Register Customer PO document in private storage
    const poBuf = Buffer.from('%PDF-1.4\nCustomer PO ACME-PO-900');
    const storage = service.getUploadStorageProvider();
    const uploadedPo = await storage.putStream('so/po-test.pdf', Readable.from(poBuf));
    const poDoc = await service.registerUploadedDocument(
      so.header.id,
      { documentKind: 'CUSTOMER_PO', remarks: 'Signed Customer PO' },
      {
        originalFilename: 'acme-po-900.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: uploadedPo.fileSizeBytes,
        sha256Checksum: uploadedPo.sha256Checksum,
        storageProvider: uploadedPo.storageProvider,
        storageKey: uploadedPo.storageKey,
      },
      { userId: creatorUser.id },
    );
    assert.equal(poDoc.documentKind, 'CUSTOMER_PO');

    // Confirm succeeds: generates official SO_CONFIRMATION_PDF + snapshots R01
    const confirmed = await service.confirmSalesOrder(
      so.header.id,
      { committedDeliveryDate: '2026-07-30' },
      { userId: confirmerUser.id },
    );
    assert.equal(confirmed.header.status, 'CONFIRMED');
    assert.equal(confirmed.revisions.length, 1);
    assert.ok(
      confirmed.documents.some(
        (d) => d.documentKind === 'SO_CONFIRMATION_PDF' && d.isOfficialConfirmation,
      ),
    );

    // Cannot delete documents once confirmed
    await assert.rejects(
      () => service.softDeleteDocument(so.header.id, poDoc.documentId, { userId: creatorUser.id }),
      (err) => err instanceof ApiError && err.statusCode === 409,
    );

    // Hold -> Resume cycle
    const held = await service.holdSalesOrder(
      so.header.id,
      { reason: 'Awaiting tooling specification sign-off' },
      { userId: confirmerUser.id },
    );
    assert.equal(held.header.status, 'ON_HOLD');
    assert.equal(held.header.preHoldStatus, 'CONFIRMED');

    const resumed = await service.resumeSalesOrder(so.header.id, {}, { userId: confirmerUser.id });
    assert.equal(resumed.header.status, 'CONFIRMED');
    assert.equal(resumed.header.preHoldStatus, null);

    // Controlled Amendment: reduce line 1 from 100 to 80 with schedule update (60 + 20 = 80)
    const amendment = await service.requestAmendment(
      so.header.id,
      {
        amendmentReason: 'Customer reduced batch 2 requirement by 20 units',
        items: [{ salesOrderItemId: item1.id, orderedQuantity: '80.000' }],
        deliverySchedules: [
          {
            salesOrderItemId: item1.id,
            scheduleId: updatedScheds[0]!.id,
            scheduleNumber: 1,
            scheduledQuantity: '60.000',
            requestedDeliveryDate: '2026-07-15',
          },
          {
            salesOrderItemId: item1.id,
            scheduleId: updatedScheds[1]!.id,
            scheduleNumber: 2,
            scheduledQuantity: '20.000',
            requestedDeliveryDate: '2026-07-30',
          },
        ],
      },
      { userId: creatorUser.id },
    );
    assert.equal(amendment.toRevisionNumber, 2);

    const amended = await service.approveAmendment(
      so.header.id,
      amendment.id,
      { reviewNotes: 'Approved reduction' },
      { userId: approverUser.id },
    );
    assert.equal(amended.header.currentRevisionNumber, 2);
    assert.equal(amended.header.displayNumber, 'SO-2026-000001 R02');
    assert.equal(amended.revisions.length, 2);
    assert.equal(amended.items.find((i) => i.id === item1.id)?.orderedQuantity, '80.000');

    // Download verified official PDF document stream
    const officialPdf = amended.documents.find((d) => d.isOfficialConfirmation)!;
    const dl = await service.prepareDocumentDownload(
      so.header.id,
      officialPdf.documentId,
      { userId: confirmerUser.id },
    );
    const dlChunks: Buffer[] = [];
    for await (const ch of dl.stream) {
      dlChunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    }
    await dl.closeHandle();
    assert.ok(Buffer.concat(dlChunks).toString('utf8').startsWith('%PDF-'));
  });
});

describe('Phase 2P.4 — HTTP Router & RBAC Enforcement', () => {
  it('enforces authentication and exact granular permissions across routes', async () => {
    const { service } = createMockHarness();
    const controller = createSalesOrderController(service);

    let activeUser: AuthenticatedUser | null = readonlyUser;
    const securityEvents: any[] = [];
    const rbac = createRbacMiddleware({
      securityEventRepo: {
        record: async (entry) => {
          securityEvents.push(entry);
          return entry as any;
        },
      },
    });
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/sales-orders',
      createSalesOrderRoutes({
        authMiddleware: (req, _res, next) => {
          if (activeUser) {
            req.user = activeUser;
            req.authSessionId = '00000000-0000-4000-8000-000000000099';
          }
          next();
        },
        csrfMiddleware: (_req, _res, next) => next(),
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
      const baseUrl = `http://127.0.0.1:${port}/api/v1/sales-orders`;

      // Unauthenticated returns 401
      activeUser = null;
      const unauthRes = await fetch(baseUrl);
      assert.equal(unauthRes.status, 401);

      // Readonly cannot create -> 403
      activeUser = readonlyUser;
      const forbiddenRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: CUSTOMER_ID, quotationId: QUOTATION_ID }),
      });
      assert.equal(forbiddenRes.status, 403);
      assert.equal(securityEvents.some((e) => e.eventType === 'ACCESS_DENIED'), true);

      // Creator can create via HTTP
      activeUser = creatorUser;
      const createRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: CUSTOMER_ID, quotationId: QUOTATION_ID }),
      });
      assert.equal(createRes.status, 201);
      const createJson = (await createRes.json()) as { success: boolean; data: SalesOrderDetailRecord };
      assert.equal(createJson.success, true);
      assert.equal(createJson.data.header.salesOrderNumber, 'SO-2026-000001');

      // Readonly can list and view
      activeUser = readonlyUser;
      const listRes = await fetch(baseUrl);
      assert.equal(listRes.status, 200);

      // PDF preview works with read permission
      const previewRes = await fetch(`${baseUrl}/${createJson.data.header.id}/pdf/preview`);
      assert.equal(previewRes.status, 200);
      assert.equal(previewRes.headers.get('content-type'), 'application/pdf');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows SUPER_ADMIN self-approval on sales orders while keeping non-SUPER_ADMIN blocked', async () => {
    const { service, users } = createMockHarness();
    const so = await service.createSalesOrderFromQuotation(
      { customerId: CUSTOMER_ID, quotationId: QUOTATION_ID },
      { userId: creatorUser.id },
    );
    await service.submitSalesOrder(so.header.id, {}, { userId: creatorUser.id });

    users.set(CREATOR_ID, makeUser(CREATOR_ID, [...ALL_SO_CREATOR_PERMS, 'sales_orders.records.approve']));
    await assert.rejects(
      () => service.approveSalesOrder(so.header.id, {}, { userId: CREATOR_ID }),
      (err) => err instanceof ApiError && err.statusCode === 403,
    );

    const superAdminUser = makeUser(
      CREATOR_ID,
      [...ALL_SO_CREATOR_PERMS, 'sales_orders.records.approve'],
      'SUPER_ADMIN',
    );
    users.set(CREATOR_ID, superAdminUser);
    const approved = await service.approveSalesOrder(
      so.header.id,
      { approvalNotes: 'Super Admin self-approval' },
      { userId: CREATOR_ID, authenticatedUser: superAdminUser },
    );
    assert.equal(approved.header.approvedBy, CREATOR_ID);
    assert.ok(approved.header.approvedAt);
  });
});
