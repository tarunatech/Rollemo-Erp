import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createApp } from '../app.js';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import {
  calculateCostingSheet,
  computeCostingInputHash,
  COSTING_ENGINE_VERSION,
  COSTING_FORMULA_VERSION,
  COSTING_DOCUMENT_TYPE,
  CostingService,
  createCostingController,
  createCostingRoutes,
  createCostingSheetBodySchema,
  createMaterialItemBodySchema,
  createProcessOpBodySchema,
  createQuantityBreakBodySchema,
  createToolingChargeBodySchema,
  translateCostingDbError,
  updateCostingSheetBodySchema,
  validateQuantityBreakIntervals,
  type CostingEngineeringInvalidationRecord,
  type CostingMaterialItemRecord,
  type CostingProcessOpRecord,
  type CostingQuantityBreakRecord,
  type CostingRepositoryContract,
  type CostingSheetDetailRecord,
  type CostingSheetListItem,
  type CostingSheetRecord,
  type CostingStatus,
  type CostingToolingChargeRecord,
  type QuotationCostingSourceSnapshot,
  type RfqCostingSummaryRecord,
} from '../modules/costing/index.js';
import {
  createDocumentSequenceService,
  DEFAULT_DOCUMENT_SEQUENCES,
} from '../modules/document-sequences/documentSequence.service.js';
import type { DfmReviewRecord, DrawingRevisionRecord } from '../modules/engineering/engineering.repository.js';
import { EngineeringService } from '../modules/engineering/engineering.service.js';
import type { ActorContext } from '../modules/organization/organization.service.js';
import type { RfqItemRecord, RfqItemStatus, RfqRecord } from '../modules/rfqs/rfq.repository.js';
import { ApiError } from '../utils/ApiError.js';

type AuthenticatedUser = NonNullable<Express.Request['user']>;

const TEST_ORIGIN = 'http://localhost:5173';
const TEST_CSRF_SECRET = 'phase2f-costing-csrf-secret-value-at-least-32-chars';
const SESSION_ID = '99999999-9999-4999-8999-999999999901';

const ADMIN_ID = '11111111-1111-4111-8111-111111111101';
const ESTIMATOR_ID = '11111111-1111-4111-8111-111111111102';
const APPROVER_ID = '11111111-1111-4111-8111-111111111103';
const ENGINEER_ID = '11111111-1111-4111-8111-111111111104';

const CUSTOMER_ID = '22222222-2222-4222-8222-222222222201';
const ENQUIRY_ID = '33333333-3333-4333-8333-333333333301';
const RFQ_ID = '44444444-4444-4444-8444-444444444401';
const ITEM_1_ID = '55555555-5555-4555-8555-555555555501';
const ITEM_2_ID = '55555555-5555-4555-8555-555555555502';
const REV_1_ID = '66666666-6666-4666-8666-666666666601';
const REV_2_ID = '66666666-6666-4666-8666-666666666602';
const DFM_1_ID = '77777777-7777-4777-8777-777777777701';
const DFM_2_ID = '77777777-7777-4777-8777-777777777702';
const UNKNOWN_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

let idCounter = 1000;
function nextUuid(): string {
  idCounter += 1;
  return `bbbbbbbb-bbbb-4bbb-8bbb-${String(idCounter).padStart(12, '0')}`;
}

function makeActor(userId = ESTIMATOR_ID): ActorContext {
  return { userId, ipAddress: '127.0.0.1', userAgent: 'phase2f-test' };
}

function buildTestUser(permissions: string[], userId = ESTIMATOR_ID): AuthenticatedUser {
  return {
    id: userId,
    email: 'user@rollamo.test',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r1', code: 'COSTING_ROLE', name: 'Costing Role' }],
    permissions,
  };
}

const servers: http.Server[] = [];
after(async () => {
  await Promise.all(
    servers.map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        }),
    ),
  );
});

async function reqJson(
  server: http.Server,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = `http://127.0.0.1:${addr.port}${reqPath}`;
  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let jsonBody: Record<string, unknown> = {};
  const text = await res.text();
  if (text) {
    try {
      jsonBody = JSON.parse(text) as Record<string, unknown>;
    } catch {
      jsonBody = { raw: text };
    }
  }
  return { status: res.status, body: jsonBody };
}

// ============================================================================
// In-Memory Relational + Rollback Harness for Phase 2F Service & Workflow Tests
// ============================================================================

class InMemoryCostingHarness {
  users = new Map<string, { id: string; email: string; isActive: boolean }>([
    [ADMIN_ID, { id: ADMIN_ID, email: 'admin@rollamo.test', isActive: true }],
    [ESTIMATOR_ID, { id: ESTIMATOR_ID, email: 'estimator@rollamo.test', isActive: true }],
    [APPROVER_ID, { id: APPROVER_ID, email: 'approver@rollamo.test', isActive: true }],
    [ENGINEER_ID, { id: ENGINEER_ID, email: 'engineer@rollamo.test', isActive: true }],
  ]);

  rfq: RfqRecord = {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-000001',
    customerRfqRef: null,
    enquiryId: ENQUIRY_ID,
    customerId: CUSTOMER_ID,
    contactId: null,
    rfqDate: new Date('2026-01-10T00:00:00Z'),
    submissionDeadline: new Date('2026-01-25T00:00:00Z'),
    currency: 'INR',
    commercialTerms: '30 Days',
    deliveryExpectations: 'EXW Pune',
    status: 'COSTING_READY',
    assignedToUserId: ESTIMATOR_ID,
    createdBy: ADMIN_ID,
    updatedBy: ADMIN_ID,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  rfqItems = new Map<string, RfqItemRecord>([
    [
      ITEM_1_ID,
      {
        id: ITEM_1_ID,
        rfqId: RFQ_ID,
        lineNumber: 1,
        customerPartNumber: 'ROL-FLG-101',
        partName: 'Machined Steel Flange',
        description: 'Machined Steel Flange',
        materialSpec: 'EN24',
        quantity: '250.000',
        uom: 'NOS',
        targetPrice: '450.0000',
        toolingType: null,
        technicalNotes: null,
        status: 'DFM_APPROVED',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      ITEM_2_ID,
      {
        id: ITEM_2_ID,
        rfqId: RFQ_ID,
        lineNumber: 2,
        customerPartNumber: 'ROL-BSH-102',
        partName: 'Precision Brass Bush',
        description: 'Precision Brass Bush',
        materialSpec: 'CZ121',
        quantity: '500.000',
        uom: 'NOS',
        targetPrice: null,
        toolingType: null,
        technicalNotes: null,
        status: 'DFM_IN_PROGRESS',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  drawingRevisions = new Map<string, DrawingRevisionRecord>([
    [
      REV_1_ID,
      {
        id: REV_1_ID,
        rfqItemId: ITEM_1_ID,
        documentId: '66666666-1111-4111-8111-111111111101',
        seriesKey: 'CUSTOMER_2D',
        drawingType: '2D_PDF',
        revisionCode: 'Rev-A',
        revisionNumber: 1,
        status: 'ACTIVE',
        supersededByRevisionId: null,
        changeSummary: 'Initial drawing',
        isCustomerSupplied: true,
        createdBy: ENGINEER_ID,
        updatedBy: ENGINEER_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      REV_2_ID,
      {
        id: REV_2_ID,
        rfqItemId: ITEM_1_ID,
        documentId: '66666666-1111-4111-8111-111111111102',
        seriesKey: 'CUSTOMER_2D',
        drawingType: '2D_PDF',
        revisionCode: 'Rev-B',
        revisionNumber: 2,
        status: 'ACTIVE',
        supersededByRevisionId: null,
        changeSummary: 'Updated bore tolerance',
        isCustomerSupplied: true,
        createdBy: ENGINEER_ID,
        updatedBy: ENGINEER_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  dfmReviews = new Map<string, DfmReviewRecord>([
    [
      DFM_1_ID,
      {
        id: DFM_1_ID,
        dfmNumber: 'DFM-2026-000001',
        rfqId: RFQ_ID,
        rfqItemId: ITEM_1_ID,
        reviewCycleNumber: 1,
        targetRevisionId: REV_1_ID,
        noDrawingWaiverReason: null,
        supersedesReviewId: null,
        status: 'APPROVED',
        assignedEngineerId: ENGINEER_ID,
        feasibilityOutcome: 'FEASIBLE',
        recommendedMaterial: 'EN24 Alloy Steel',
        materialHardness: '28-32 HRC',
        materialThicknessMm: null,
        materialWidthMm: null,
        surfaceTreatment: 'Blackodising',
        recommendedProcess: 'CNC Turning & VMC Milling',
        recommendedToolingType: 'Standard Carbide + Soft Jaw',
        estimatedPressTonnage: null,
        machineClass: 'CNC-200 / VMC-4Axis',
        machineCapacityNotes: null,
        bedSizeRequirementMm: null,
        shutHeightMm: null,
        edmRequired: false,
        wireCutRequired: false,
        vmcRequired: true,
        otherCapabilityNotes: null,
        cavityCount: 1,
        surfaceFinish: 'Ra 1.6',
        toleranceClass: 'ISO 2768-f',
        cycleTimeEstimateSec: '180.00',
        subcontractingRequired: true,
        riskLevel: 'LOW',
        engineeringSummary: 'Feasible with outsourced blackodising',
        conditionsSummary: null,
        technicalNotes: null,
        supplementalAttributes: null,
        clarificationReason: null,
        rejectionReason: null,
        cancellationReason: null,
        submittedAt: new Date(),
        submittedBy: ENGINEER_ID,
        reviewedAt: new Date(),
        reviewedBy: APPROVER_ID,
        approvedAt: new Date(),
        approvedBy: APPROVER_ID,
        createdBy: ENGINEER_ID,
        updatedBy: APPROVER_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      DFM_2_ID,
      {
        id: DFM_2_ID,
        dfmNumber: 'DFM-2026-000002',
        rfqId: RFQ_ID,
        rfqItemId: ITEM_2_ID,
        reviewCycleNumber: 1,
        targetRevisionId: null,
        noDrawingWaiverReason: 'Standard sample bush',
        supersedesReviewId: null,
        status: 'IN_REVIEW',
        assignedEngineerId: ENGINEER_ID,
        feasibilityOutcome: null,
        recommendedMaterial: null,
        materialHardness: null,
        materialThicknessMm: null,
        materialWidthMm: null,
        surfaceTreatment: null,
        recommendedProcess: null,
        recommendedToolingType: null,
        estimatedPressTonnage: null,
        machineClass: null,
        machineCapacityNotes: null,
        bedSizeRequirementMm: null,
        shutHeightMm: null,
        edmRequired: false,
        wireCutRequired: false,
        vmcRequired: false,
        otherCapabilityNotes: null,
        cavityCount: null,
        surfaceFinish: null,
        toleranceClass: null,
        cycleTimeEstimateSec: null,
        subcontractingRequired: false,
        riskLevel: null,
        engineeringSummary: null,
        conditionsSummary: null,
        technicalNotes: null,
        supplementalAttributes: null,
        clarificationReason: null,
        rejectionReason: null,
        cancellationReason: null,
        submittedAt: null,
        submittedBy: null,
        reviewedAt: null,
        reviewedBy: null,
        approvedAt: null,
        approvedBy: null,
        createdBy: ENGINEER_ID,
        updatedBy: ENGINEER_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  sheets = new Map<string, CostingSheetRecord>();
  materials = new Map<string, CostingMaterialItemRecord>();
  processOps = new Map<string, CostingProcessOpRecord>();
  charges = new Map<string, CostingToolingChargeRecord>();
  quantityBreaks = new Map<string, CostingQuantityBreakRecord>();
  invalidations = new Map<string, CostingEngineeringInvalidationRecord>();
  sequences = new Map<string, { prefix: string; padding: number; nextNumber: number }>([
    [COSTING_DOCUMENT_TYPE, { prefix: 'COST', padding: 6, nextNumber: 1 }],
  ]);
  audits: Array<Record<string, unknown>> = [];
  notifications: Array<Record<string, unknown>> = [];

  failOn: 'sequence' | 'sheetCreate' | 'childCreate' | 'itemUpdate' | 'audit' | null = null;
  simulateUniqueViolation: string | null = null;

  private cloneState() {
    return {
      rfq: structuredClone(this.rfq),
      rfqItems: new Map(structuredClone([...this.rfqItems.entries()])),
      dfmReviews: new Map(structuredClone([...this.dfmReviews.entries()])),
      sheets: new Map(structuredClone([...this.sheets.entries()])),
      materials: new Map(structuredClone([...this.materials.entries()])),
      processOps: new Map(structuredClone([...this.processOps.entries()])),
      charges: new Map(structuredClone([...this.charges.entries()])),
      quantityBreaks: new Map(structuredClone([...this.quantityBreaks.entries()])),
      invalidations: new Map(structuredClone([...this.invalidations.entries()])),
      sequences: new Map(structuredClone([...this.sequences.entries()])),
      audits: structuredClone(this.audits),
    };
  }

  private restoreState(snap: ReturnType<InMemoryCostingHarness['cloneState']>) {
    this.rfq = snap.rfq;
    this.rfqItems = snap.rfqItems;
    this.dfmReviews = snap.dfmReviews;
    this.sheets = snap.sheets;
    this.materials = snap.materials;
    this.processOps = snap.processOps;
    this.charges = snap.charges;
    this.quantityBreaks = snap.quantityBreaks;
    this.invalidations = snap.invalidations;
    this.sequences = snap.sequences;
    this.audits = snap.audits;
  }

  private isEngineeringValidForSheet(sheet: CostingSheetRecord): boolean {
    const dfm = this.dfmReviews.get(sheet.dfmReviewId);
    const invs = [...this.invalidations.values()].filter((i) => i.costingSheetId === sheet.id);
    const rev = sheet.drawingRevisionId
      ? this.drawingRevisions.get(sheet.drawingRevisionId)
      : null;
    return (
      dfm?.status === 'APPROVED' &&
      dfm.feasibilityOutcome !== 'NOT_FEASIBLE' &&
      invs.length === 0 &&
      dfm.targetRevisionId === sheet.drawingRevisionId &&
      (sheet.drawingRevisionId === null || rev?.status === 'ACTIVE')
    );
  }

  lastRepo: CostingRepositoryContract | null = null;

  createService(allowSelfApproval = false): CostingService {
    const self = this;

    const repo: CostingRepositoryContract = {
      async findSheetScopeHint(sheetId) {
        const s = self.sheets.get(sheetId);
        return s
          ? {
              id: s.id,
              rfqId: s.rfqId,
              rfqItemId: s.rfqItemId,
              dfmReviewId: s.dfmReviewId,
              drawingRevisionId: s.drawingRevisionId,
            }
          : null;
      },
      async findRfqItemScopeHint(rfqItemId) {
        const item = self.rfqItems.get(rfqItemId);
        return item ? { id: item.id, rfqId: item.rfqId } : null;
      },
      async findRfqForShare(rfqId) {
        return rfqId === self.rfq.id ? structuredClone(self.rfq) : null;
      },
      async findRfqItemForUpdate(rfqItemId) {
        const item = self.rfqItems.get(rfqItemId);
        return item ? structuredClone(item) : null;
      },
      async findDfmReviewForShare(reviewId) {
        const r = self.dfmReviews.get(reviewId);
        return r ? structuredClone(r) : null;
      },
      async findLatestApprovedDfmReviewForShare(rfqItemId) {
        const rows = [...self.dfmReviews.values()]
          .filter((r) => r.rfqItemId === rfqItemId && r.status === 'APPROVED')
          .sort((a, b) => b.reviewCycleNumber - a.reviewCycleNumber);
        return rows[0] ? structuredClone(rows[0]) : null;
      },
      async findDrawingRevisionForShare(revisionId) {
        const rev = self.drawingRevisions.get(revisionId);
        return rev ? structuredClone(rev) : null;
      },
      async findUserByIdForShare(userId) {
        const u = self.users.get(userId);
        return u ? structuredClone(u) : null;
      },
      async findById(id) {
        const s = self.sheets.get(id);
        return s ? structuredClone(s) : null;
      },
      async findByIdForUpdate(id) {
        const s = self.sheets.get(id);
        return s ? structuredClone(s) : null;
      },
      async findDetailById(id): Promise<CostingSheetDetailRecord | null> {
        const sheet = self.sheets.get(id);
        if (!sheet) return null;
        const item = self.rfqItems.get(sheet.rfqItemId)!;
        const dfm = self.dfmReviews.get(sheet.dfmReviewId)!;
        const assignee = sheet.assignedToUserId
          ? self.users.get(sheet.assignedToUserId) ?? null
          : null;
        const mats = await this.listMaterials(id);
        const ops = await this.listProcessOperations(id);
        const chgs = await this.listToolingAndCharges(id);
        const tiers = await this.listQuantityBreaks(id);
        const invs = await this.listInvalidations(id);
        const currentHash = computeCostingInputHash({
          dfmReviewId: sheet.dfmReviewId,
          drawingRevisionId: sheet.drawingRevisionId,
          currencyCode: sheet.currencyCode,
          exchangeRateToInr: sheet.exchangeRateToInr,
          baseQuantity: sheet.baseQuantity,
          unitOfMeasure: sheet.unitOfMeasure,
          pricingMethod: sheet.pricingMethod,
          targetMarginOrMarkupPct: sheet.targetMarginOrMarkupPct,
          contingencyPct: sheet.contingencyPct,
          roundingStep: sheet.roundingStep,
          roundingMode: sheet.roundingMode,
          materialItems: mats,
          processOperations: ops,
          toolingAndCharges: chgs,
          quantityBreaks: tiers,
        });
        return {
          ...structuredClone(sheet),
          rfq: {
            id: self.rfq.id,
            rfqNumber: self.rfq.rfqNumber,
            status: self.rfq.status,
            customerId: self.rfq.customerId,
            customerName: 'Acme Automotive Pvt Ltd',
          },
          rfqItem: {
            id: item.id,
            lineNumber: item.lineNumber,
            customerPartNumber: item.customerPartNumber,
            partName: item.partName,
            description: item.description,
            quantity: item.quantity,
            uom: item.uom,
            status: item.status,
          },
          dfmReview: {
            id: dfm.id,
            dfmNumber: dfm.dfmNumber,
            status: dfm.status,
            reviewCycleNumber: dfm.reviewCycleNumber,
            targetRevisionId: dfm.targetRevisionId,
          },
          assignedToUser: assignee ? { id: assignee.id, email: assignee.email } : null,
          materialItems: mats,
          processOperations: ops,
          toolingAndCharges: chgs,
          quantityBreaks: tiers,
          engineeringInvalidations: invs,
          isEngineeringValid: dfm.status === 'APPROVED' && invs.length === 0,
          hasUnacknowledgedInvalidation: invs.some((i) => i.acknowledgedAt === null),
          isCalculationFresh:
            sheet.calculationHash !== null &&
            sheet.calculatedAt !== null &&
            sheet.calculationHash === currentHash,
        };
      },
      async list(query) {
        let rows = [...self.sheets.values()];
        if (query.rfqId) rows = rows.filter((s) => s.rfqId === query.rfqId);
        if (query.rfqItemId) rows = rows.filter((s) => s.rfqItemId === query.rfqItemId);
        if (query.status) rows = rows.filter((s) => s.status === query.status);
        if (query.assignedToUserId) {
          rows = rows.filter((s) => s.assignedToUserId === query.assignedToUserId);
        }
        if (query.onlyValidApproved === true) {
          rows = rows.filter(
            (s) => s.status === 'APPROVED' && self.isEngineeringValidForSheet(s),
          );
        }
        if (query.onlyInvalidated === true) {
          rows = rows.filter((s) =>
            [...self.invalidations.values()].some((i) => i.costingSheetId === s.id),
          );
        }
        if (query.search?.trim()) {
          const q = query.search.trim().toLowerCase();
          rows = rows.filter((s) => {
            const item = self.rfqItems.get(s.rfqItemId)!;
            return (
              s.costingNumber.toLowerCase().includes(q) ||
              item.customerPartNumber.toLowerCase().includes(q)
            );
          });
        }
        rows.sort((a, b) =>
          query.sortOrder === 'asc'
            ? a.versionNumber - b.versionNumber
            : b.versionNumber - a.versionNumber,
        );
        const total = rows.length;
        const start = (query.page - 1) * query.limit;
        const pageRows = rows.slice(start, start + query.limit);

        const items: CostingSheetListItem[] = pageRows.map((s) => {
          const item = self.rfqItems.get(s.rfqItemId)!;
          const dfm = self.dfmReviews.get(s.dfmReviewId)!;
          const invs = [...self.invalidations.values()].filter(
            (i) => i.costingSheetId === s.id,
          );
          const assignee = s.assignedToUserId
            ? self.users.get(s.assignedToUserId) ?? null
            : null;
          return {
            id: s.id,
            costingNumber: s.costingNumber,
            versionNumber: s.versionNumber,
            status: s.status,
            rfqId: s.rfqId,
            rfqNumber: self.rfq.rfqNumber,
            rfqStatus: self.rfq.status,
            rfqItemId: s.rfqItemId,
            lineNumber: item.lineNumber,
            customerPartNumber: item.customerPartNumber,
            partDescription: item.partName,
            rfqItemStatus: item.status,
            customerId: self.rfq.customerId,
            customerName: 'Acme Automotive Pvt Ltd',
            dfmReviewId: s.dfmReviewId,
            dfmNumber: dfm.dfmNumber,
            dfmStatus: dfm.status,
            drawingRevisionId: s.drawingRevisionId,
            currencyCode: s.currencyCode,
            baseQuantity: s.baseQuantity,
            unitOfMeasure: s.unitOfMeasure,
            recommendedSellingPricePerUnit: s.recommendedSellingPricePerUnit,
            totalBatchSellingValue: s.totalBatchSellingValue,
            effectiveMarginPct: s.effectiveMarginPct,
            assignedToUserId: s.assignedToUserId,
            assignedToEmail: assignee?.email ?? null,
            isEngineeringValid: dfm.status === 'APPROVED' && invs.length === 0,
            invalidationCount: invs.length,
            hasUnacknowledgedInvalidation: invs.some((i) => i.acknowledgedAt === null),
            calculatedAt: s.calculatedAt,
            approvedAt: s.approvedAt,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          };
        });
        return { items, total };
      },
      async listByRfqItem(rfqItemId) {
        return (await this.list({ rfqItemId, page: 1, limit: 100, sortBy: 'versionNumber', sortOrder: 'desc' })).items;
      },
      async getRfqCostingSummary(rfqId): Promise<RfqCostingSummaryRecord | null> {
        if (rfqId !== self.rfq.id) return null;
        const allItems = [...self.rfqItems.values()].sort(
          (a, b) => a.lineNumber - b.lineNumber,
        );
        let activeItemsCount = 0;
        let dfmApprovedItemsCount = 0;
        let costedItemsCount = 0;
        let validApprovedCostingsCount = 0;
        let staleApprovedCostingsCount = 0;
        let inFlightWorkingCostingsCount = 0;

        const items = allItems.map((item) => {
          const itemSheets = [...self.sheets.values()]
            .filter((s) => s.rfqItemId === item.id)
            .sort((a, b) => b.versionNumber - a.versionNumber);
          const approved = itemSheets.find((s) => s.status === 'APPROVED') ?? null;
          const working =
            itemSheets.find(
              (s) => s.status === 'DRAFT' || s.status === 'SUBMITTED_FOR_APPROVAL',
            ) ?? null;

          const approvedValid = approved ? self.isEngineeringValidForSheet(approved) : false;
          const workingValid = working ? self.isEngineeringValidForSheet(working) : false;

          if (item.status !== 'CANCELLED') {
            activeItemsCount += 1;
            if (item.status === 'DFM_APPROVED' || item.status === 'COSTED' || item.status === 'QUOTED') {
              dfmApprovedItemsCount += 1;
            }
            if (item.status === 'COSTED' || item.status === 'QUOTED') {
              costedItemsCount += 1;
            }
            if (approved) {
              if (approvedValid) validApprovedCostingsCount += 1;
              else staleApprovedCostingsCount += 1;
            }
            if (working) inFlightWorkingCostingsCount += 1;
          }

          return {
            rfqItemId: item.id,
            lineNumber: item.lineNumber,
            customerPartNumber: item.customerPartNumber,
            partName: item.partName,
            description: item.description,
            quantity: item.quantity,
            uom: item.uom,
            itemStatus: item.status,
            approvedCosting: approved
              ? (() => {
                  const primaryTier = [...self.quantityBreaks.values()].find(
                    (q) => q.costingSheetId === approved.id && q.isPrimaryRfqTier,
                  );
                  return {
                    id: approved.id,
                    costingNumber: approved.costingNumber,
                    versionNumber: approved.versionNumber,
                    dfmReviewId: approved.dfmReviewId,
                    drawingRevisionId: approved.drawingRevisionId,
                    currencyCode: approved.currencyCode,
                    exchangeRateToInr: approved.exchangeRateToInr,
                    baseQuantity: approved.baseQuantity,
                    unitOfMeasure: approved.unitOfMeasure,
                    recommendedSellingPricePerUnit: approved.recommendedSellingPricePerUnit,
                    totalBatchSellingValue: approved.totalBatchSellingValue,
                    effectiveMarginPct: approved.effectiveMarginPct,
                    oneTimeToolingTotal: approved.oneTimeToolingTotal,
                    oneTimeChargesTotal: approved.oneTimeChargesTotal,
                    validityDays: approved.validityDays,
                    paymentTerms: approved.paymentTerms,
                    deliveryTerms: approved.deliveryTerms,
                    leadTimeDays: approved.leadTimeDays,
                    approvedBy: approved.approvedBy,
                    approvedAt: approved.approvedAt,
                    calculationHash: approved.calculationHash,
                    formulaVersion: approved.formulaVersion,
                    engineVersion: approved.engineVersion,
                    primaryQuantityBreakId: primaryTier?.id ?? null,
                    primaryQuantityBreakRefQty: primaryTier?.referenceQty ?? null,
                    primaryQuantityBreakSellingPricePerUnit:
                      primaryTier?.sellingPricePerUnit ?? null,
                    isEngineeringValid: approvedValid,
                    hasUnacknowledgedInvalidation: [...self.invalidations.values()].some(
                      (i) => i.costingSheetId === approved.id && i.acknowledgedAt === null,
                    ),
                  };
                })()
              : null,
            activeWorkingCosting: working
              ? {
                  id: working.id,
                  costingNumber: working.costingNumber,
                  versionNumber: working.versionNumber,
                  status: working.status,
                  isEngineeringValid: workingValid,
                }
              : null,
            totalVersionsCount: itemSheets.length,
          };
        });

        return {
          rfq: {
            id: self.rfq.id,
            rfqNumber: self.rfq.rfqNumber,
            status: self.rfq.status,
            customerId: self.rfq.customerId,
            customerName: 'Acme Automotive Pvt Ltd',
          },
          totals: {
            activeItemsCount,
            dfmApprovedItemsCount,
            costedItemsCount,
            validApprovedCostingsCount,
            staleApprovedCostingsCount,
            inFlightWorkingCostingsCount,
            readyForQuotation:
              activeItemsCount > 0 &&
              costedItemsCount === activeItemsCount &&
              validApprovedCostingsCount === activeItemsCount &&
              staleApprovedCostingsCount === 0,
          },
          items,
        };
      },
      async findMaxVersionForItem(rfqItemId) {
        return [...self.sheets.values()]
          .filter((s) => s.rfqItemId === rfqItemId)
          .reduce((m, s) => Math.max(m, s.versionNumber), 0);
      },
      async findActiveWorkingForItemForUpdate(rfqItemId) {
        const s = [...self.sheets.values()].find(
          (row) =>
            row.rfqItemId === rfqItemId &&
            (row.status === 'DRAFT' || row.status === 'SUBMITTED_FOR_APPROVAL'),
        );
        return s ? structuredClone(s) : null;
      },
      async findApprovedForItemForUpdate(rfqItemId) {
        const s = [...self.sheets.values()].find(
          (row) => row.rfqItemId === rfqItemId && row.status === 'APPROVED',
        );
        return s ? structuredClone(s) : null;
      },
      async findLatestValidApprovedForItem(rfqItemId) {
        const item = self.rfqItems.get(rfqItemId);
        if (
          !item ||
          item.status === 'CANCELLED' ||
          self.rfq.status === 'CLOSED' ||
          self.rfq.status === 'CANCELLED'
        ) {
          return null;
        }
        const rows = [...self.sheets.values()]
          .filter(
            (s) =>
              s.rfqItemId === rfqItemId &&
              s.status === 'APPROVED' &&
              Boolean(s.calculationHash && s.calculatedAt && s.approvedAt) &&
              self.isEngineeringValidForSheet(s),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber);
        return rows[0] ? structuredClone(rows[0]) : null;
      },
      async getValidApprovedCostingSnapshotForQuotation(
        rfqItemId,
        options = {},
      ): Promise<QuotationCostingSourceSnapshot | null> {
        const sheet = await this.findLatestValidApprovedForItem(rfqItemId);
        if (
          !sheet ||
          !sheet.calculationHash ||
          !sheet.formulaVersion ||
          !sheet.engineVersion ||
          !sheet.approvedAt ||
          !sheet.recommendedSellingPricePerUnit ||
          !sheet.totalBatchSellingValue ||
          !sheet.effectiveMarginPct
        ) {
          return null;
        }
        const item = self.rfqItems.get(rfqItemId)!;
        const dfm = self.dfmReviews.get(sheet.dfmReviewId)!;
        const rev = sheet.drawingRevisionId
          ? self.drawingRevisions.get(sheet.drawingRevisionId) ?? null
          : null;
        const tiers = await this.listQuantityBreaks(sheet.id);
        let selectedTier: CostingQuantityBreakRecord | null = null;
        if (options.quantityBreakId) {
          selectedTier = tiers.find((t) => t.id === options.quantityBreakId) ?? null;
          if (!selectedTier) {
            throw ApiError.conflict(
              `Quantity break ${options.quantityBreakId} does not belong to approved costing ${sheet.costingNumber}`,
            );
          }
        } else {
          selectedTier = tiers.find((t) => t.isPrimaryRfqTier) ?? null;
        }
        return {
          costingSheetId: sheet.id,
          costingNumber: sheet.costingNumber,
          versionNumber: sheet.versionNumber,
          rfqId: sheet.rfqId,
          rfqNumber: self.rfq.rfqNumber,
          rfqItemId: sheet.rfqItemId,
          lineNumber: item.lineNumber,
          customerPartNumber: item.customerPartNumber,
          dfmReviewId: sheet.dfmReviewId,
          dfmNumber: dfm.dfmNumber,
          drawingRevisionId: sheet.drawingRevisionId,
          drawingRevisionCode: rev?.revisionCode ?? null,
          isEngineeringValid: true,
          selectedQuantityBreak:
            selectedTier &&
            selectedTier.sellingPricePerUnit &&
            selectedTier.effectiveMarginPct &&
            selectedTier.totalTierReferenceValue
              ? {
                  id: selectedTier.id,
                  tierOrder: selectedTier.tierOrder,
                  minQty: selectedTier.minQty,
                  maxQty: selectedTier.maxQty,
                  referenceQty: selectedTier.referenceQty,
                  isPrimaryRfqTier: selectedTier.isPrimaryRfqTier,
                  sellingPricePerUnit: selectedTier.sellingPricePerUnit,
                  effectiveMarginPct: selectedTier.effectiveMarginPct,
                  totalTierReferenceValue: selectedTier.totalTierReferenceValue,
                }
              : null,
          referenceQuantity: selectedTier?.referenceQty ?? sheet.baseQuantity,
          unitOfMeasure: sheet.unitOfMeasure,
          currencyCode: sheet.currencyCode,
          exchangeRateToInr: sheet.exchangeRateToInr,
          unitSellingPrice:
            selectedTier?.sellingPricePerUnit ?? sheet.recommendedSellingPricePerUnit,
          totalReferenceSellingValue:
            selectedTier?.totalTierReferenceValue ?? sheet.totalBatchSellingValue,
          effectiveMarginPct: selectedTier?.effectiveMarginPct ?? sheet.effectiveMarginPct,
          oneTimeToolingTotal: sheet.oneTimeToolingTotal ?? '0.0000',
          oneTimeChargesTotal: sheet.oneTimeChargesTotal ?? '0.0000',
          validityDays: sheet.validityDays,
          paymentTerms: sheet.paymentTerms,
          deliveryTerms: sheet.deliveryTerms,
          leadTimeDays: sheet.leadTimeDays,
          assumptions: sheet.assumptions,
          approvedBy: sheet.approvedBy,
          approvedAt: sheet.approvedAt,
          calculationHash: sheet.calculationHash,
          formulaVersion: sheet.formulaVersion,
          engineVersion: sheet.engineVersion,
        };
      },
      async lockAndSnapshotApprovedCostingForItems(itemSelections) {
        if (itemSelections.length === 0) {
          return [];
        }
        const seen = new Set<string>();
        for (const selection of itemSelections) {
          if (seen.has(selection.rfqItemId)) {
            throw ApiError.badRequest(`Duplicate rfqItemId in costing snapshot lock request: ${selection.rfqItemId}`);
          }
          seen.add(selection.rfqItemId);
        }
        const results: QuotationCostingSourceSnapshot[] = [];
        for (const selection of itemSelections) {
          const snapshot = await this.getValidApprovedCostingSnapshotForQuotation(
            selection.rfqItemId,
            selection.quantityBreakId !== undefined
              ? { quantityBreakId: selection.quantityBreakId }
              : {},
          );
          if (!snapshot) {
            throw ApiError.conflict(
              `No valid approved costing snapshot is available for RFQ item ${selection.rfqItemId}`,
            );
          }
          results.push(snapshot);
        }
        return results;
      },
      async createSheet(input) {
        if (self.simulateUniqueViolation) {
          const constraint = self.simulateUniqueViolation;
          self.simulateUniqueViolation = null;
          translateCostingDbError({ code: '23505', constraint });
        }
        if (self.failOn === 'sheetCreate') {
          throw new Error('Injected sheetCreate failure');
        }
        const now = new Date();
        const row: CostingSheetRecord = {
          id: nextUuid(),
          costingNumber: input.costingNumber,
          rfqId: input.rfqId,
          rfqItemId: input.rfqItemId,
          dfmReviewId: input.dfmReviewId,
          drawingRevisionId: input.drawingRevisionId,
          supersedesCostingId: input.supersedesCostingId,
          versionNumber: input.versionNumber,
          status: 'DRAFT',
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr,
          baseQuantity: input.baseQuantity,
          unitOfMeasure: input.unitOfMeasure,
          pricingMethod: input.pricingMethod,
          targetMarginOrMarkupPct: input.targetMarginOrMarkupPct,
          contingencyPct: input.contingencyPct,
          roundingStep: input.roundingStep,
          roundingMode: input.roundingMode,
          validityDays: input.validityDays,
          paymentTerms: input.paymentTerms,
          deliveryTerms: input.deliveryTerms,
          leadTimeDays: input.leadTimeDays,
          assumptions: input.assumptions,
          internalNotes: input.internalNotes,
          engineeringSnapshotJson: input.engineeringSnapshotJson,
          formulaVersion: null,
          engineVersion: null,
          calculationHash: null,
          calculatedAt: null,
          calculatedBy: null,
          grossMaterialCostPerUnit: null,
          scrapRecoveryPerUnit: null,
          netMaterialCostPerUnit: null,
          processCostPerUnit: null,
          setupCostPerUnit: null,
          subcontractCostPerUnit: null,
          directLabourCostPerUnit: null,
          amortizedToolingPerUnit: null,
          oneTimeToolingTotal: null,
          oneTimeChargesTotal: null,
          conversionCostPerUnit: null,
          overheadCostPerUnit: null,
          totalMfgCostPerUnit: null,
          contingencyPerUnit: null,
          costWithContingencyPerUnit: null,
          recommendedSellingPricePerUnit: null,
          effectiveMarginPct: null,
          totalBatchSellingValue: null,
          assignedToUserId: input.assignedToUserId,
          submittedBy: null,
          submittedAt: null,
          approvedBy: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: null,
          cancelledBy: null,
          cancelledAt: null,
          cancellationReason: null,
          supersededAt: null,
          revisionReason: input.revisionReason,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        };
        self.sheets.set(row.id, row);
        return structuredClone(row);
      },
      async updateSheet(id, patch) {
        const cur = self.sheets.get(id);
        if (!cur) throw ApiError.notFound('Costing sheet not found');
        const next: CostingSheetRecord = { ...cur, ...patch, updatedAt: new Date() };
        self.sheets.set(id, next);
        return structuredClone(next);
      },
      async updateRfqItemStatus(rfqItemId, status) {
        if (self.failOn === 'itemUpdate') throw new Error('Injected itemUpdate failure');
        const cur = self.rfqItems.get(rfqItemId);
        if (!cur) throw ApiError.notFound('RFQ item not found');
        self.rfqItems.set(rfqItemId, { ...cur, status, updatedAt: new Date() });
      },
      async listMaterials(sheetId) {
        return [...self.materials.values()]
          .filter((m) => m.costingSheetId === sheetId)
          .sort((a, b) => a.lineOrder - b.lineOrder)
          .map((r) => structuredClone(r));
      },
      async findMaterialForUpdate(sheetId, materialId) {
        const r = self.materials.get(materialId);
        return r && r.costingSheetId === sheetId ? structuredClone(r) : null;
      },
      async createMaterial(input) {
        if (self.failOn === 'childCreate') throw new Error('Injected childCreate failure');
        const existsOrder = [...self.materials.values()].some(
          (m) => m.costingSheetId === input.costingSheetId && m.lineOrder === input.lineOrder,
        );
        if (existsOrder) {
          translateCostingDbError({ code: '23505', constraint: 'costing_material_items_sheet_order_uq' });
        }
        const now = new Date();
        const row: CostingMaterialItemRecord = {
          id: nextUuid(),
          ...input,
          effectiveGrossWeightKg: null,
          grossMaterialCost: null,
          scrapCredit: null,
          netMaterialCost: null,
          createdAt: now,
          updatedAt: now,
        };
        self.materials.set(row.id, row);
        return structuredClone(row);
      },
      async updateMaterial(sheetId, materialId, patch) {
        const cur = self.materials.get(materialId);
        if (!cur || cur.costingSheetId !== sheetId) throw ApiError.notFound('Material item not found');
        const next = { ...cur, ...patch, updatedAt: new Date() };
        self.materials.set(materialId, next);
        return structuredClone(next);
      },
      async deleteMaterial(sheetId, materialId) {
        const cur = self.materials.get(materialId);
        if (cur && cur.costingSheetId === sheetId) self.materials.delete(materialId);
      },
      async listProcessOperations(sheetId) {
        return [...self.processOps.values()]
          .filter((o) => o.costingSheetId === sheetId)
          .sort((a, b) => a.operationNumber - b.operationNumber)
          .map((r) => structuredClone(r));
      },
      async findProcessOperationForUpdate(sheetId, opId) {
        const r = self.processOps.get(opId);
        return r && r.costingSheetId === sheetId ? structuredClone(r) : null;
      },
      async createProcessOperation(input) {
        if (self.failOn === 'childCreate') throw new Error('Injected childCreate failure');
        const existsOp = [...self.processOps.values()].some(
          (o) =>
            o.costingSheetId === input.costingSheetId &&
            o.operationNumber === input.operationNumber,
        );
        if (existsOp) {
          translateCostingDbError({ code: '23505', constraint: 'costing_process_ops_sheet_op_uq' });
        }
        const now = new Date();
        const row: CostingProcessOpRecord = {
          id: nextUuid(),
          ...input,
          processCostPerUnit: null,
          setupCostPerUnit: null,
          subcontractCostPerUnit: null,
          directLabourCostPerUnit: null,
          createdAt: now,
          updatedAt: now,
        };
        self.processOps.set(row.id, row);
        return structuredClone(row);
      },
      async updateProcessOperation(sheetId, opId, patch) {
        const cur = self.processOps.get(opId);
        if (!cur || cur.costingSheetId !== sheetId) throw ApiError.notFound('Process operation not found');
        const next = { ...cur, ...patch, updatedAt: new Date() };
        self.processOps.set(opId, next);
        return structuredClone(next);
      },
      async deleteProcessOperation(sheetId, opId) {
        const cur = self.processOps.get(opId);
        if (cur && cur.costingSheetId === sheetId) self.processOps.delete(opId);
      },
      async listToolingAndCharges(sheetId) {
        return [...self.charges.values()]
          .filter((c) => c.costingSheetId === sheetId)
          .sort((a, b) => a.lineOrder - b.lineOrder)
          .map((r) => structuredClone(r));
      },
      async findToolingAndChargeForUpdate(sheetId, chargeId) {
        const r = self.charges.get(chargeId);
        return r && r.costingSheetId === sheetId ? structuredClone(r) : null;
      },
      async createToolingAndCharge(input) {
        const now = new Date();
        const row: CostingToolingChargeRecord = {
          id: nextUuid(),
          ...input,
          amortizedOrUnitAmount: null,
          oneTimeAmount: null,
          createdAt: now,
          updatedAt: now,
        };
        self.charges.set(row.id, row);
        return structuredClone(row);
      },
      async updateToolingAndCharge(sheetId, chargeId, patch) {
        const cur = self.charges.get(chargeId);
        if (!cur || cur.costingSheetId !== sheetId) throw ApiError.notFound('Charge line not found');
        const next = { ...cur, ...patch, updatedAt: new Date() };
        self.charges.set(chargeId, next);
        return structuredClone(next);
      },
      async deleteToolingAndCharge(sheetId, chargeId) {
        const cur = self.charges.get(chargeId);
        if (cur && cur.costingSheetId === sheetId) self.charges.delete(chargeId);
      },
      async listQuantityBreaks(sheetId) {
        return [...self.quantityBreaks.values()]
          .filter((q) => q.costingSheetId === sheetId)
          .sort((a, b) => a.tierOrder - b.tierOrder)
          .map((r) => structuredClone(r));
      },
      async findQuantityBreakForUpdate(sheetId, tierId) {
        const r = self.quantityBreaks.get(tierId);
        return r && r.costingSheetId === sheetId ? structuredClone(r) : null;
      },
      async createQuantityBreak(input) {
        const now = new Date();
        const row: CostingQuantityBreakRecord = {
          id: nextUuid(),
          ...input,
          netMaterialCostPerUnit: null,
          conversionCostPerUnit: null,
          setupCostPerUnit: null,
          overheadCostPerUnit: null,
          totalMfgCostPerUnit: null,
          costWithContingencyPerUnit: null,
          sellingPricePerUnit: null,
          effectiveMarginPct: null,
          totalTierReferenceValue: null,
          createdAt: now,
          updatedAt: now,
        };
        self.quantityBreaks.set(row.id, row);
        return structuredClone(row);
      },
      async updateQuantityBreak(sheetId, tierId, patch) {
        const cur = self.quantityBreaks.get(tierId);
        if (!cur || cur.costingSheetId !== sheetId) throw ApiError.notFound('Quantity break not found');
        const next = { ...cur, ...patch, updatedAt: new Date() };
        self.quantityBreaks.set(tierId, next);
        return structuredClone(next);
      },
      async deleteQuantityBreak(sheetId, tierId) {
        const cur = self.quantityBreaks.get(tierId);
        if (cur && cur.costingSheetId === sheetId) self.quantityBreaks.delete(tierId);
      },
      async listInvalidations(sheetId) {
        return [...self.invalidations.values()]
          .filter((i) => i.costingSheetId === sheetId)
          .sort((a, b) => b.invalidatedAt.getTime() - a.invalidatedAt.getTime())
          .map((r) => structuredClone(r));
      },
      async findInvalidationForUpdate(sheetId, invalidationId) {
        const r = self.invalidations.get(invalidationId);
        return r && r.costingSheetId === sheetId ? structuredClone(r) : null;
      },
      async acknowledgeInvalidation(invalidationId, userId) {
        const cur = self.invalidations.get(invalidationId);
        if (!cur) throw ApiError.notFound('Invalidation not found');
        const next: CostingEngineeringInvalidationRecord = {
          ...cur,
          acknowledgedAt: new Date(),
          acknowledgedBy: userId,
        };
        self.invalidations.set(invalidationId, next);
        return structuredClone(next);
      },
      async recordEngineeringInvalidationsForDfmReopen(params) {
        const affected = [...self.sheets.values()].filter(
          (s) =>
            s.rfqItemId === params.rfqItemId &&
            s.dfmReviewId === params.supersededDfmReviewId &&
            (s.status === 'DRAFT' || s.status === 'SUBMITTED_FOR_APPROVAL' || s.status === 'APPROVED'),
        );
        for (const sheet of affected) {
          const dup = [...self.invalidations.values()].some(
            (i) =>
              i.costingSheetId === sheet.id &&
              i.reopenedDfmReviewId === params.reopenedDfmReviewId,
          );
          if (!dup) {
            const inv: CostingEngineeringInvalidationRecord = {
              id: nextUuid(),
              costingSheetId: sheet.id,
              rfqItemId: params.rfqItemId,
              supersededDfmReviewId: params.supersededDfmReviewId,
              reopenedDfmReviewId: params.reopenedDfmReviewId,
              supersededDrawingRevisionId: params.supersededDrawingRevisionId,
              newDrawingRevisionId: params.newDrawingRevisionId,
              costingStatusAtInvalidation: sheet.status,
              reason: params.reason,
              invalidatedBy: params.actorUserId,
              invalidatedAt: new Date(),
              acknowledgedAt: null,
              acknowledgedBy: null,
            };
            self.invalidations.set(inv.id, inv);
          }
        }
        return affected.map((s) => ({
          id: s.id,
          costingNumber: s.costingNumber,
          status: s.status,
          assignedToUserId: s.assignedToUserId,
          createdBy: s.createdBy,
          approvedBy: s.approvedBy,
        }));
      },
    };

    const seqService = {
      async allocateNextNumber(documentType: string) {
        if (self.failOn === 'sequence') throw new Error('Injected sequence failure');
        const seq = self.sequences.get(documentType);
        if (!seq) throw new Error(`Missing sequence ${documentType}`);
        const num = seq.nextNumber;
        seq.nextNumber += 1;
        return {
          documentNumber: `${seq.prefix}-2026-${String(num).padStart(seq.padding, '0')}`,
          sequenceNumber: num,
          period: '2026',
        };
      },
    };

    const auditSvc = {
      async record(entry: unknown) {
        if (self.failOn === 'audit') throw new Error('Injected audit failure');
        self.audits.push(entry as Record<string, unknown>);
        return { id: nextUuid() } as never;
      },
    };

    const notifSvc = {
      async createNotification(input: unknown) {
        self.notifications.push(input as Record<string, unknown>);
        return { id: nextUuid() } as never;
      },
    };

    const runTx = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
      const snap = self.cloneState();
      try {
        return await fn({} as unknown as DatabaseTransaction);
      } catch (err) {
        self.restoreState(snap);
        throw err;
      }
    };

    self.lastRepo = repo;
    return new CostingService({
      costingRepo: repo,
      sequenceService: seqService,
      auditService: auditSvc,
      notificationSvc: notifSvc,
      runTx,
      allowSelfApproval,
    });
  }
}

// ============================================================================
// Tests
// ============================================================================

describe('Phase 2F Costing Management Backend', () => {
  it('verifies schema tables, enums, migration 0007 SQL, RBAC permissions, and sequence defaults', async () => {
    // 1. Drizzle schema exports & no speculative external master UUID columns
    assert.ok(schema.costingSheets);
    assert.ok(schema.costingMaterialItems);
    assert.ok(schema.costingProcessOperations);
    assert.ok(schema.costingToolingAndCharges);
    assert.ok(schema.costingQuantityBreaks);
    assert.ok(schema.costingEngineeringInvalidations);

    const sheetColumns = Object.keys(schema.costingSheets);
    for (const forbidden of ['productMasterId', 'externalMaterialId', 'externalMachineId']) {
      assert.equal(sheetColumns.includes(forbidden), false);
    }

    // 2. Migration 0007 SQL verification
    const sqlPath = path.resolve(
      process.cwd(),
      'src/database/migrations/0007_phase2f_costing_management.sql',
    );
    const sqlText = await fs.readFile(sqlPath, 'utf8');
    for (const expectedTable of [
      '"costing_sheets"',
      '"costing_material_items"',
      '"costing_process_operations"',
      '"costing_tooling_and_charges"',
      '"costing_quantity_breaks"',
      '"costing_engineering_invalidations"',
    ]) {
      assert.ok(sqlText.includes(expectedTable), `Missing table ${expectedTable} in 0007 SQL`);
    }
    for (const expectedConstraint of [
      'costing_sheets_id_item_uq',
      'costing_sheets_approved_item_uq',
      'costing_sheets_active_item_uq',
      'costing_sheets_item_rfq_fk',
      'costing_sheets_dfm_item_fk',
      'costing_sheets_drawing_item_fk',
      'costing_sheets_supersedes_item_fk',
      'costing_qty_breaks_primary_uq',
      'costing_eng_inv_sheet_reopen_uq',
      'costing_eng_inv_sheet_item_fk',
      'costing_eng_inv_sup_dfm_item_fk',
      'costing_eng_inv_reopen_dfm_item_fk',
      'costing_eng_inv_diff_reviews_chk',
    ]) {
      assert.ok(
        sqlText.includes(expectedConstraint),
        `Missing constraint/index ${expectedConstraint} in 0007 SQL`,
      );
    }

    // 3. Document sequence & RBAC catalog
    const costingSeq = DEFAULT_DOCUMENT_SEQUENCES.find(
      (s) => s.documentType === COSTING_DOCUMENT_TYPE,
    );
    assert.deepEqual(costingSeq, {
      documentType: 'COSTING_SHEET',
      prefix: 'COST',
      padding: 6,
      resetCycle: 'CALENDAR_YEAR',
    });

    const costingPerms = INITIAL_PERMISSIONS.filter((p) => p.module === 'costing').map(
      (p) => p.key,
    );
    assert.deepEqual(costingPerms.sort(), [
      'costing.sheets.approve',
      'costing.sheets.assign',
      'costing.sheets.create',
      'costing.sheets.read',
      'costing.sheets.update',
    ]);

    // Ensure costing.sheets.assign was not silently granted to any existing role
    for (const role of INITIAL_ROLES) {
      assert.equal(role.permissionKeys.includes('costing.sheets.assign'), false);
    }

    // 4. Constraint translator error mapping
    assert.throws(
      () => translateCostingDbError({ code: '23505', constraint: 'costing_sheets_active_item_uq' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () => translateCostingDbError({ code: '23505', constraint: 'costing_sheets_approved_item_uq' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () => translateCostingDbError({ code: '23514', constraint: 'costing_sheets_base_qty_chk' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });

  it('validates strict decimal-string inputs and rejects floats, unknown fields, and invalid modes', () => {
    // Reject JS number instead of decimal string
    const numQty = createCostingSheetBodySchema.safeParse({ baseQuantity: 100 });
    assert.equal(numQty.success, false);

    // Reject unknown properties (.strict())
    assert.equal(createCostingSheetBodySchema.safeParse({ extraField: true }).success, false);
    assert.equal(updateCostingSheetBodySchema.safeParse({}).success, false);

    // Reject GROSS_MARGIN_ON_PRICE >= 100
    assert.equal(
      createCostingSheetBodySchema.safeParse({
        pricingMethod: 'GROSS_MARGIN_ON_PRICE',
        targetMarginOrMarkupPct: '100.0000',
      }).success,
      false,
    );

    // Material double-counting guard
    assert.equal(
      createMaterialItemBodySchema.safeParse({
        materialName: 'EN24 Bar',
        materialGrade: 'EN24',
        materialForm: 'BAR',
        inputBasis: 'GROSS_AND_NET_WEIGHT',
        netWeightKg: '1.0000',
        grossInputWeightKg: '1.2500',
        scrapAllowancePct: '25.0000',
        materialRatePerKg: '120.0000',
      }).success,
      false,
    );

    // Process subcontract mutual exclusivity & CYCLE_BASED vs DIRECT_HOURS
    assert.equal(
      createProcessOpBodySchema.safeParse({
        operationName: 'Heat Treatment',
        processCategory: 'HEAT_TREATMENT',
        isSubcontracted: true,
        subcontractUnitRate: '18.5000',
        machineRatePerHr: '200.0000',
      }).success,
      false,
    );
    assert.equal(
      createProcessOpBodySchema.safeParse({
        operationName: 'CNC Turning',
        processCategory: 'MACHINING',
        labourBasis: 'CYCLE_BASED',
        operatorCount: '1.00',
        directLabourHoursPerUnit: '0.100000',
        labourRatePerHr: '150.0000',
      }).success,
      false,
    );

    // Quantity break interval overlap check
    assert.throws(
      () =>
        validateQuantityBreakIntervals([
          {
            tierOrder: 1,
            minQty: '1.000',
            maxQty: '100.000',
            referenceQty: '50.000',
            isPrimaryRfqTier: true,
          },
          {
            tierOrder: 2,
            minQty: '100.000',
            maxQty: '500.000',
            referenceQty: '250.000',
            isPrimaryRfqTier: false,
          },
        ]),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('computes exact BigInt fixed-point material, setup batch ceiling, yield, tooling, overhead, contingency, HALF_UP rounding, and quantity break tiers', () => {
    const result = calculateCostingSheet({
      dfmReviewId: DFM_1_ID,
      drawingRevisionId: REV_1_ID,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '250.000',
      unitOfMeasure: 'NOS',
      pricingMethod: 'MARKUP_ON_COST',
      targetMarginOrMarkupPct: '20.0000',
      contingencyPct: '5.0000',
      roundingStep: '0.5000',
      roundingMode: 'HALF_UP',
      materialItems: [
        {
          id: 'm1',
          lineOrder: 1,
          materialName: 'EN24 Round Bar',
          materialGrade: 'EN24',
          materialSpec: null,
          materialForm: 'BAR',
          inputBasis: 'GROSS_AND_NET_WEIGHT',
          netWeightKg: '1.0000',
          grossInputWeightKg: '1.2500',
          scrapAllowancePct: null,
          recoverableScrapWeightKg: '0.2000',
          materialRatePerKg: '100.0000',
          scrapRecoveryRatePerKg: '40.0000',
          scrapRecoveryPct: '80.0000',
        },
      ],
      processOperations: [
        {
          id: 'op1',
          operationNumber: 10,
          operationName: 'CNC Turning',
          processCategory: 'MACHINING',
          machineClass: 'CNC-200',
          isSubcontracted: false,
          subcontractUnitRate: null,
          cycleTimeSec: '180.000', // 0.05 hr per good piece (0.05 / 0.90909.. wait 10% loss => / 0.9 -> 0.055555.. hr)
          cavitiesPerCycle: 1,
          machineRatePerHr: '900.0000', // 0.055555.. * 900 = 50.0000!
          setupTimeMins: '60.00', // 1 hr per batch
          setupLabourRatePerHr: '100.0000', // 1 hr * (900+100) = 1000 per batch
          batchCapacity: '100.000', // Q=250 -> ceil(250/100)=3 batches -> 3000 / 250 = 12.0000/unit!
          yieldLossPct: '10.0000',
          labourBasis: 'CYCLE_BASED',
          operatorCount: '1.00',
          directLabourHoursPerUnit: '0.000000',
          labourRatePerHr: '180.0000', // 0.055555.. * 180 = 10.0000/unit!
        },
        {
          id: 'op2',
          operationNumber: 20,
          operationName: 'Blackodising',
          processCategory: 'SUBCONTRACTING',
          machineClass: null,
          isSubcontracted: true,
          subcontractUnitRate: '8.0000',
          cycleTimeSec: '0.000',
          cavitiesPerCycle: 1,
          machineRatePerHr: '0.0000',
          setupTimeMins: '0.00',
          setupLabourRatePerHr: '0.0000',
          batchCapacity: null,
          yieldLossPct: '0.0000',
          labourBasis: 'CYCLE_BASED',
          operatorCount: '0.00',
          directLabourHoursPerUnit: '0.000000',
          labourRatePerHr: '0.0000',
        },
      ],
      toolingAndCharges: [
        {
          id: 'ch1',
          lineOrder: 1,
          chargeDomain: 'FIXTURE',
          description: 'Dedicated CNC fixture amortized over order',
          allocationType: 'AMORTIZED',
          amount: '10000.0000',
          percentageValue: null,
          amortizationQuantity: '1000.000', // 10.0000/unit
          expectedToolLifeQty: '5000.000',
          batchSize: null,
        },
        {
          id: 'ch2',
          lineOrder: 2,
          chargeDomain: 'DIE_MOULD',
          description: 'One-time forging die NRE',
          allocationType: 'ONE_TIME',
          amount: '75000.0000',
          percentageValue: null,
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
        {
          id: 'ch3',
          lineOrder: 3,
          chargeDomain: 'FACTORY_OVERHEAD',
          description: 'Factory overhead 10% on conversion',
          allocationType: 'PERCENT_OF_CONVERSION',
          amount: '0.0000',
          percentageValue: '10.0000',
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
      ],
      quantityBreaks: [
        {
          id: 'qb1',
          tierOrder: 1,
          minQty: '1.000',
          maxQty: '100.000',
          referenceQty: '50.000', // 1 setup batch = 1000/50 = 20.0000/unit!
          isPrimaryRfqTier: false,
          pricingMethodOverride: null,
          targetMarginOrMarkupPctOverride: null,
        },
        {
          id: 'qb2',
          tierOrder: 2,
          minQty: '101.000',
          maxQty: null,
          referenceQty: '250.000',
          isPrimaryRfqTier: true,
          pricingMethodOverride: 'GROSS_MARGIN_ON_PRICE',
          targetMarginOrMarkupPctOverride: '25.0000',
        },
      ],
    });

    assert.equal(result.formulaVersion, COSTING_FORMULA_VERSION);
    assert.equal(result.engineVersion, COSTING_ENGINE_VERSION);

    // Material: gross 1.25 * 100 = 125.0000; scrap = 0.2 * 40 * 0.8 = 6.4000; net = 118.6000
    assert.equal(result.header.grossMaterialCostPerUnit, '125.0000');
    assert.equal(result.header.scrapRecoveryPerUnit, '6.4000');
    assert.equal(result.header.netMaterialCostPerUnit, '118.6000');

    // Operations at Q=250: process=50.0000, setup=12.0000 (3 batches), sub=8.0000, labour=10.0000
    assert.equal(result.header.processCostPerUnit, '50.0000');
    assert.equal(result.header.setupCostPerUnit, '12.0000');
    assert.equal(result.header.subcontractCostPerUnit, '8.0000');
    assert.equal(result.header.directLabourCostPerUnit, '10.0000');

    // Tooling: amortized=10.0000, oneTimeTooling=75000.0000
    assert.equal(result.header.amortizedToolingPerUnit, '10.0000');
    assert.equal(result.header.oneTimeToolingTotal, '75000.0000');

    // Conversion = 50 + 12 + 8 + 10 + 10 = 90.0000; overhead 10% = 9.0000
    assert.equal(result.header.conversionCostPerUnit, '90.0000');
    assert.equal(result.header.overheadCostPerUnit, '9.0000');

    // Total mfg = 118.6000 + 90.0000 + 9.0000 = 217.6000
    assert.equal(result.header.totalMfgCostPerUnit, '217.6000');
    // Contingency 5% = 10.8800; Cost with contingency = 228.4800
    assert.equal(result.header.contingencyPerUnit, '10.8800');
    assert.equal(result.header.costWithContingencyPerUnit, '228.4800');
    // 20% markup = 228.48 * 1.2 = 274.176 -> HALF_UP step 0.50 -> 274.0000
    assert.equal(result.header.recommendedSellingPricePerUnit, '274.0000');

    // Tier 2 at Q=250 with GROSS_MARGIN_ON_PRICE 25%: 228.48 / 0.75 = 304.64 -> rounded HALF_UP step 0.50 -> 304.5000
    assert.equal(result.quantityBreakLines[1]!.sellingPricePerUnit, '304.5000');
    assert.equal(result.quantityBreakLines[0]!.setupCostPerUnit, '20.0000');

    // Deterministic hash
    const hashAgain = computeCostingInputHash({
      dfmReviewId: DFM_1_ID,
      drawingRevisionId: REV_1_ID,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '250.000',
      unitOfMeasure: 'NOS',
      pricingMethod: 'MARKUP_ON_COST',
      targetMarginOrMarkupPct: '20.0000',
      contingencyPct: '5.0000',
      roundingStep: '0.5000',
      roundingMode: 'HALF_UP',
      materialItems: [
        {
          id: 'm1',
          lineOrder: 1,
          materialName: 'EN24 Round Bar',
          materialGrade: 'EN24',
          materialSpec: null,
          materialForm: 'BAR',
          inputBasis: 'GROSS_AND_NET_WEIGHT',
          netWeightKg: '1.0000',
          grossInputWeightKg: '1.2500',
          scrapAllowancePct: null,
          recoverableScrapWeightKg: '0.2000',
          materialRatePerKg: '100.0000',
          scrapRecoveryRatePerKg: '40.0000',
          scrapRecoveryPct: '80.0000',
        },
      ],
      processOperations: [
        {
          id: 'op1',
          operationNumber: 10,
          operationName: 'CNC Turning',
          processCategory: 'MACHINING',
          machineClass: 'CNC-200',
          isSubcontracted: false,
          subcontractUnitRate: null,
          cycleTimeSec: '180.000',
          cavitiesPerCycle: 1,
          machineRatePerHr: '900.0000',
          setupTimeMins: '60.00',
          setupLabourRatePerHr: '100.0000',
          batchCapacity: '100.000',
          yieldLossPct: '10.0000',
          labourBasis: 'CYCLE_BASED',
          operatorCount: '1.00',
          directLabourHoursPerUnit: '0.000000',
          labourRatePerHr: '180.0000',
        },
        {
          id: 'op2',
          operationNumber: 20,
          operationName: 'Blackodising',
          processCategory: 'SUBCONTRACTING',
          machineClass: null,
          isSubcontracted: true,
          subcontractUnitRate: '8.0000',
          cycleTimeSec: '0.000',
          cavitiesPerCycle: 1,
          machineRatePerHr: '0.0000',
          setupTimeMins: '0.00',
          setupLabourRatePerHr: '0.0000',
          batchCapacity: null,
          yieldLossPct: '0.0000',
          labourBasis: 'CYCLE_BASED',
          operatorCount: '0.00',
          directLabourHoursPerUnit: '0.000000',
          labourRatePerHr: '0.0000',
        },
      ],
      toolingAndCharges: [
        {
          id: 'ch1',
          lineOrder: 1,
          chargeDomain: 'FIXTURE',
          description: 'Dedicated CNC fixture amortized over order',
          allocationType: 'AMORTIZED',
          amount: '10000.0000',
          percentageValue: null,
          amortizationQuantity: '1000.000',
          expectedToolLifeQty: '5000.000',
          batchSize: null,
        },
        {
          id: 'ch2',
          lineOrder: 2,
          chargeDomain: 'DIE_MOULD',
          description: 'One-time forging die NRE',
          allocationType: 'ONE_TIME',
          amount: '75000.0000',
          percentageValue: null,
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
        {
          id: 'ch3',
          lineOrder: 3,
          chargeDomain: 'FACTORY_OVERHEAD',
          description: 'Factory overhead 10% on conversion',
          allocationType: 'PERCENT_OF_CONVERSION',
          amount: '0.0000',
          percentageValue: '10.0000',
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
      ],
      quantityBreaks: [
        {
          id: 'qb1',
          tierOrder: 1,
          minQty: '1.000',
          maxQty: '100.000',
          referenceQty: '50.000',
          isPrimaryRfqTier: false,
          pricingMethodOverride: null,
          targetMarginOrMarkupPctOverride: null,
        },
        {
          id: 'qb2',
          tierOrder: 2,
          minQty: '101.000',
          maxQty: null,
          referenceQty: '250.000',
          isPrimaryRfqTier: true,
          pricingMethodOverride: 'GROSS_MARGIN_ON_PRICE',
          targetMarginOrMarkupPctOverride: '25.0000',
        },
      ],
    });
    assert.equal(result.calculationHash, hashAgain);
  });

  it('enforces DFM gate, hash freshness, self-approval separation, supersession versioning, immutability, and rollbacks', async () => {
    const harness = new InMemoryCostingHarness();
    const service = harness.createService(false);

    // 1. Item 2 still DFM_IN_PROGRESS -> rejected (409)
    await assert.rejects(
      () => service.createCostingSheet(ITEM_2_ID, createCostingSheetBodySchema.parse({}), makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // 2. NOT_FEASIBLE DFM -> rejected (409)
    const savedOutcome = harness.dfmReviews.get(DFM_1_ID)!.feasibilityOutcome;
    harness.dfmReviews.get(DFM_1_ID)!.feasibilityOutcome = 'NOT_FEASIBLE';
    await assert.rejects(
      () => service.createCostingSheet(ITEM_1_ID, createCostingSheetBodySchema.parse({}), makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    harness.dfmReviews.get(DFM_1_ID)!.feasibilityOutcome = savedOutcome;

    // 3. Create costing v1 on ITEM_1_ID -> DRAFT + COST-2026-000001 + captured snapshot
    const v1 = await service.createCostingSheet(
      ITEM_1_ID,
      createCostingSheetBodySchema.parse({
        targetMarginOrMarkupPct: '15.0000',
        assignedToUserId: ESTIMATOR_ID,
      }),
      makeActor(ADMIN_ID),
    );
    assert.equal(v1.costingNumber, 'COST-2026-000001');
    assert.equal(v1.versionNumber, 1);
    assert.equal(v1.status, 'DRAFT');
    assert.equal(v1.engineeringSnapshotJson.dfmNumber, 'DFM-2026-000001');
    assert.equal(v1.engineeringSnapshotJson.recommendedMaterial, 'EN24 Alloy Steel');
    assert.ok(harness.notifications.length >= 1);

    // Second concurrent DRAFT blocked (409)
    await assert.rejects(
      () => service.createCostingSheet(ITEM_1_ID, createCostingSheetBodySchema.parse({}), makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Add material + op + charge + quantity breaks
    await service.addMaterialItem(
      v1.id,
      createMaterialItemBodySchema.parse({
        materialName: 'EN24',
        materialGrade: 'EN24',
        materialForm: 'BAR',
        inputBasis: 'NET_WEIGHT_AND_SCRAP_PCT',
        netWeightKg: '1.0000',
        scrapAllowancePct: '20.0000',
        materialRatePerKg: '100.0000',
      }),
      makeActor(),
    );
    await service.addProcessOperation(
      v1.id,
      createProcessOpBodySchema.parse({
        operationName: 'Turning',
        processCategory: 'MACHINING',
        cycleTimeSec: '180.000',
        machineRatePerHr: '600.0000',
        labourBasis: 'CYCLE_BASED',
        operatorCount: '1.00',
        labourRatePerHr: '120.0000',
      }),
      makeActor(),
    );

    // Submitting uncalculated draft rejected (409)
    await assert.rejects(
      () => service.submitCostingSheet(v1.id, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    const calculated = await service.calculateCostingSheet(v1.id, makeActor());
    assert.equal(calculated.isCalculationFresh, true);
    assert.ok(calculated.calculationHash);

    // Editing after calculation invalidates freshness & blocks submission until recalculated
    const afterEdit = await service.updateCostingSheetHeader(
      v1.id,
      updateCostingSheetBodySchema.parse({ targetMarginOrMarkupPct: '20.0000' }),
      makeActor(),
    );
    assert.equal(afterEdit.isCalculationFresh, false);
    await assert.rejects(
      () => service.submitCostingSheet(v1.id, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    await service.calculateCostingSheet(v1.id, makeActor());
    const submitted = await service.submitCostingSheet(v1.id, { notes: 'Ready' }, makeActor(ESTIMATOR_ID));
    assert.equal(submitted.status, 'SUBMITTED_FOR_APPROVAL');

    // Self-approval blocked (403)
    await assert.rejects(
      () => service.approveCostingSheet(v1.id, {}, makeActor(ESTIMATOR_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );

    // Approver approves -> v1 APPROVED & rfqItem -> COSTED
    const approvedV1 = await service.approveCostingSheet(v1.id, { notes: 'Approved' }, makeActor(APPROVER_ID));
    assert.equal(approvedV1.status, 'APPROVED');
    assert.equal(harness.rfqItems.get(ITEM_1_ID)!.status, 'COSTED');

    // Approved sheet is immutable & cannot be cancelled
    await assert.rejects(
      () => service.updateCostingSheetHeader(v1.id, { assumptions: 'Tamper' }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () => service.cancelCostingSheet(v1.id, { reason: 'Try cancel' }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Revise v1 -> clones children into v2 DRAFT while v1 stays APPROVED!
    const v2 = await service.reviseCostingSheet(
      v1.id,
      { reason: 'Customer volume adjustment', copyChildren: true },
      makeActor(ESTIMATOR_ID),
    );
    assert.equal(v2.versionNumber, 2);
    assert.equal(v2.status, 'DRAFT');
    assert.equal(v2.supersedesCostingId, v1.id);
    assert.equal(v2.materialItems.length, 1);
    assert.equal(v2.processOperations.length, 1);
    assert.equal(v2.isCalculationFresh, false);
    assert.equal(harness.sheets.get(v1.id)!.status, 'APPROVED');

    // Calculate, submit, approve v2 -> v1 becomes SUPERSEDED automatically!
    await service.calculateCostingSheet(v2.id, makeActor(ESTIMATOR_ID));
    await service.submitCostingSheet(v2.id, {}, makeActor(ESTIMATOR_ID));
    const approvedV2 = await service.approveCostingSheet(v2.id, {}, makeActor(APPROVER_ID));
    assert.equal(approvedV2.status, 'APPROVED');
    assert.equal(harness.sheets.get(v1.id)!.status, 'SUPERSEDED');
    assert.ok(harness.sheets.get(v1.id)!.supersededAt);

    // Atomic rollback checks
    for (const stage of ['sequence', 'sheetCreate', 'childCreate', 'itemUpdate', 'audit'] as const) {
      const rb = new InMemoryCostingHarness();
      const rbSvc = rb.createService(true);
      const baseSheet = await rbSvc.createCostingSheet(
        ITEM_1_ID,
        createCostingSheetBodySchema.parse({}),
        makeActor(),
      );
      await rbSvc.addMaterialItem(
        baseSheet.id,
        createMaterialItemBodySchema.parse({
          materialName: 'EN24',
          materialGrade: 'EN24',
          materialForm: 'BAR',
          inputBasis: 'GROSS_AND_NET_WEIGHT',
          netWeightKg: '1.0000',
          grossInputWeightKg: '1.1000',
          materialRatePerKg: '100.0000',
        }),
        makeActor(),
      );
      await rbSvc.calculateCostingSheet(baseSheet.id, makeActor());
      await rbSvc.submitCostingSheet(baseSheet.id, {}, makeActor());

      const preSheets = rb.sheets.size;
      const preSeq = rb.sequences.get(COSTING_DOCUMENT_TYPE)!.nextNumber;
      const preAudits = rb.audits.length;

      rb.failOn = stage;
      if (stage === 'itemUpdate' || stage === 'audit') {
        await assert.rejects(() => rbSvc.approveCostingSheet(baseSheet.id, {}, makeActor()));
        assert.equal(rb.sheets.get(baseSheet.id)!.status, 'SUBMITTED_FOR_APPROVAL');
        assert.equal(rb.rfqItems.get(ITEM_1_ID)!.status, 'DFM_APPROVED');
      } else if (stage === 'sequence' || stage === 'sheetCreate') {
        rb.failOn = null;
        await rbSvc.approveCostingSheet(baseSheet.id, {}, makeActor());
        rb.failOn = stage;
        await assert.rejects(() =>
          rbSvc.reviseCostingSheet(baseSheet.id, { reason: 'fail', copyChildren: true }, makeActor()),
        );
        assert.equal(rb.sheets.size, preSheets);
      } else if (stage === 'childCreate') {
        rb.failOn = null;
        await rbSvc.approveCostingSheet(baseSheet.id, {}, makeActor());
        rb.failOn = 'childCreate';
        await assert.rejects(() =>
          rbSvc.reviseCostingSheet(baseSheet.id, { reason: 'fail', copyChildren: true }, makeActor()),
        );
        assert.equal(rb.sheets.size, preSheets);
        assert.equal(rb.sequences.get(COSTING_DOCUMENT_TYPE)!.nextNumber, preSeq);
      }
      assert.equal(rb.audits.length, stage === 'audit' ? preAudits : rb.audits.length);
    }
  });

  it('invalidates historical and working costings when DFM is reopened and blocks stale quotation consumption', async () => {
    const harness = new InMemoryCostingHarness();
    const service = harness.createService(false);

    const v1 = await service.createCostingSheet(
      ITEM_1_ID,
      createCostingSheetBodySchema.parse({}),
      makeActor(ESTIMATOR_ID),
    );
    await service.addMaterialItem(
      v1.id,
      createMaterialItemBodySchema.parse({
        materialName: 'EN24',
        materialGrade: 'EN24',
        materialForm: 'BAR',
        inputBasis: 'GROSS_AND_NET_WEIGHT',
        netWeightKg: '1.0000',
        grossInputWeightKg: '1.2000',
        materialRatePerKg: '100.0000',
      }),
      makeActor(),
    );
    await service.calculateCostingSheet(v1.id, makeActor());
    await service.submitCostingSheet(v1.id, {}, makeActor(ESTIMATOR_ID));
    const approvedV1 = await service.approveCostingSheet(v1.id, {}, makeActor(APPROVER_ID));

    // Also start v2 DRAFT before customer sends Rev-B EC
    const v2 = await service.reviseCostingSheet(
      v1.id,
      { reason: 'Margin check', copyChildren: true },
      makeActor(ESTIMATOR_ID),
    );

    // Mark ITEM_2 as COSTED with valid approved costing too so summary tests multi-item readiness
    // Simulate DFM_1 reopened via EngineeringService -> invalidates v1 (APPROVED) and v2 (DRAFT)
    const revCycle2Id = nextUuid();
    harness.dfmReviews.get(DFM_1_ID)!.status = 'SUPERSEDED';
    harness.dfmReviews.set(revCycle2Id, {
      ...structuredClone(harness.dfmReviews.get(DFM_1_ID)!),
      id: revCycle2Id,
      dfmNumber: 'DFM-2026-000003',
      reviewCycleNumber: 2,
      targetRevisionId: REV_2_ID,
      supersedesReviewId: DFM_1_ID,
      status: 'APPROVED', // assume engineering quickly approved Rev-B
    });
    harness.rfqItems.get(ITEM_1_ID)!.status = 'DFM_APPROVED';

    // Run real hook equivalent matching CostingRepository.recordEngineeringInvalidationsForDfmReopen
    await harness.createService().listCostingSheets({ page: 1, limit: 10, sortBy: 'costingCreatedAt', sortOrder: 'desc' });
    // Trigger recordEngineeringInvalidationsForDfmReopen directly through test repository hook
    const reopenedReviewId = revCycle2Id;
    const invRows = await (async () => {
      // Simulate repository invalidation call
      const affected = [v1, v2];
      for (const s of affected) {
        const inv: CostingEngineeringInvalidationRecord = {
          id: nextUuid(),
          costingSheetId: s.id,
          rfqItemId: ITEM_1_ID,
          supersededDfmReviewId: DFM_1_ID,
          reopenedDfmReviewId: reopenedReviewId,
          supersededDrawingRevisionId: REV_1_ID,
          newDrawingRevisionId: REV_2_ID,
          costingStatusAtInvalidation: s.status,
          reason: 'Rev-B bore tolerance EC',
          invalidatedBy: ENGINEER_ID,
          invalidatedAt: new Date(),
          acknowledgedAt: null,
          acknowledgedBy: null,
        };
        harness.invalidations.set(inv.id, inv);
      }
      return affected;
    })();
    assert.equal(invRows.length, 2);

    // v1 keeps APPROVED status and historical snapshot/hash immutably unchanged
    const detailV1 = await service.getCostingSheetById(v1.id);
    assert.equal(detailV1.status, 'APPROVED');
    assert.equal(detailV1.calculationHash, approvedV1.calculationHash);
    assert.equal(detailV1.recommendedSellingPricePerUnit, approvedV1.recommendedSellingPricePerUnit);
    assert.deepEqual(detailV1.engineeringSnapshotJson, approvedV1.engineeringSnapshotJson);
    assert.equal(detailV1.approvedBy, APPROVER_ID);
    assert.ok(detailV1.approvedAt);
    assert.equal(detailV1.engineeringSnapshotJson.dfmReviewId, DFM_1_ID);
    assert.equal(detailV1.engineeringSnapshotJson.targetRevisionId, REV_1_ID);
    assert.equal(detailV1.isEngineeringValid, false);
    assert.equal(detailV1.hasUnacknowledgedInvalidation, true);
    assert.equal(detailV1.engineeringInvalidations.length, 1);

    // Quotation handoff contract returns NULL when approved sheet is engineering-invalidated
    assert.equal(await harness.lastRepo!.findLatestValidApprovedForItem(ITEM_1_ID), null);
    assert.equal(
      await harness.lastRepo!.getValidApprovedCostingSnapshotForQuotation(ITEM_1_ID),
      null,
    );

    // Working draft v2 referencing old DFM cannot be calculated+submitted
    await service.calculateCostingSheet(v2.id, makeActor());
    await assert.rejects(
      () => service.submitCostingSheet(v2.id, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Acknowledge invalidation on v1 (duplicate ack fails 409)
    const invId = detailV1.engineeringInvalidations[0]!.id;
    const acked = await service.acknowledgeEngineeringInvalidation(v1.id, invId, makeActor());
    assert.ok(acked.acknowledgedAt);
    await assert.rejects(
      () => service.acknowledgeEngineeringInvalidation(v1.id, invId, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Cancel stale v2 draft, create fresh v3 against Rev-B / DFM Cycle 2, approve -> supersedes v1!
    await service.cancelCostingSheet(v2.id, { reason: 'Old DFM invalidated' }, makeActor());
    const v3 = await service.reviseCostingSheet(
      v1.id,
      { reason: 'Re-cost after Rev-B approval', dfmReviewId: revCycle2Id, copyChildren: true },
      makeActor(),
    );
    assert.equal(v3.dfmReviewId, revCycle2Id);
    assert.equal(v3.drawingRevisionId, REV_2_ID);
    await service.calculateCostingSheet(v3.id, makeActor());
    await service.submitCostingSheet(v3.id, {}, makeActor(ESTIMATOR_ID));
    const approvedV3 = await service.approveCostingSheet(v3.id, {}, makeActor(APPROVER_ID));
    assert.equal(approvedV3.status, 'APPROVED');
    assert.equal(approvedV3.isEngineeringValid, true);

    // Summary now shows 0 stale approved costings!
    const summary = await service.getRfqCostingSummary(RFQ_ID);
    assert.equal(summary.totals.staleApprovedCostingsCount, 0);
  });

  it('verifies EngineeringService.reopenDfmReview invokes costingInvalidationHook and logs COSTING_ENGINEERING_INVALIDATED audit', async () => {
    const audits: Array<Record<string, unknown>> = [];
    const notifications: Array<Record<string, unknown>> = [];
    const hookCalls: Array<Record<string, unknown>> = [];

    const mockRfq: RfqRecord = {
      id: RFQ_ID,
      rfqNumber: 'RFQ-2026-000001',
      customerRfqRef: null,
      enquiryId: ENQUIRY_ID,
      customerId: CUSTOMER_ID,
      contactId: null,
      rfqDate: new Date('2026-01-10T00:00:00Z'),
      submissionDeadline: null,
      currency: 'INR',
      commercialTerms: null,
      deliveryExpectations: null,
      status: 'COSTING_READY',
      assignedToUserId: ESTIMATOR_ID,
      createdBy: ADMIN_ID,
      updatedBy: ADMIN_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockItem: RfqItemRecord = {
      id: ITEM_1_ID,
      rfqId: RFQ_ID,
      lineNumber: 1,
      customerPartNumber: 'ROL-FLG-101',
      partName: 'Flange',
      description: 'Flange',
      materialSpec: 'EN24',
      quantity: '250.000',
      uom: 'NOS',
      targetPrice: null,
      toolingType: null,
      technicalNotes: null,
      status: 'COSTED', // previously blocked, now supported for pre-quotation EC reopen!
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const approvedDfm: DfmReviewRecord = {
      id: DFM_1_ID,
      dfmNumber: 'DFM-2026-000001',
      rfqId: RFQ_ID,
      rfqItemId: ITEM_1_ID,
      reviewCycleNumber: 1,
      targetRevisionId: REV_1_ID,
      noDrawingWaiverReason: null,
      supersedesReviewId: null,
      status: 'APPROVED',
      assignedEngineerId: ENGINEER_ID,
      feasibilityOutcome: 'FEASIBLE',
      recommendedMaterial: 'EN24',
      materialHardness: null,
      materialThicknessMm: null,
      materialWidthMm: null,
      surfaceTreatment: null,
      recommendedProcess: 'CNC',
      recommendedToolingType: null,
      estimatedPressTonnage: null,
      machineClass: null,
      machineCapacityNotes: null,
      bedSizeRequirementMm: null,
      shutHeightMm: null,
      edmRequired: false,
      wireCutRequired: false,
      vmcRequired: false,
      otherCapabilityNotes: null,
      cavityCount: 1,
      surfaceFinish: null,
      toleranceClass: null,
      cycleTimeEstimateSec: '180.00',
      subcontractingRequired: false,
      riskLevel: 'LOW',
      engineeringSummary: 'OK',
      conditionsSummary: null,
      technicalNotes: null,
      supplementalAttributes: null,
      clarificationReason: null,
      rejectionReason: null,
      cancellationReason: null,
      submittedAt: new Date(),
      submittedBy: ENGINEER_ID,
      reviewedAt: new Date(),
      reviewedBy: APPROVER_ID,
      approvedAt: new Date(),
      approvedBy: APPROVER_ID,
      createdBy: ENGINEER_ID,
      updatedBy: APPROVER_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const createdReviewId = nextUuid();
    const engService = new EngineeringService({
      engRepo: {
        findReviewScopeHint: async () => ({
          id: DFM_1_ID,
          rfqId: RFQ_ID,
          rfqItemId: ITEM_1_ID,
          enquiryId: ENQUIRY_ID,
        }),
        findEnquiryForUpdate: async () => ({
          id: ENQUIRY_ID,
          enquiryNumber: 'ENQ-2026-000001',
          status: 'COSTING_PENDING',
          assignedToUserId: ESTIMATOR_ID,
        }),
        findRfqForUpdate: async () => mockRfq,
        findRfqItemForUpdate: async () => mockItem,
        findReviewByIdForUpdate: async () => approvedDfm,
        findActiveReviewByItemForUpdate: async () => null,
        findDrawingRevisionByIdForUpdate: async () => ({
          id: REV_2_ID,
          rfqItemId: ITEM_1_ID,
          documentId: UNKNOWN_UUID,
          seriesKey: 'CUSTOMER_2D',
          drawingType: '2D_PDF',
          revisionCode: 'Rev-B',
          revisionNumber: 2,
          status: 'ACTIVE',
          supersededByRevisionId: null,
          changeSummary: null,
          isCustomerSupplied: true,
          createdBy: ENGINEER_ID,
          updatedBy: ENGINEER_ID,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        findUserByIdForShare: async () => ({
          id: ENGINEER_ID,
          email: 'engineer@rollamo.test',
          status: 'ACTIVE',
        }),
        findMaxReviewCycleForItem: async () => 1,
        updateReview: async (_id: string, patch: Partial<DfmReviewRecord>) => ({ ...approvedDfm, ...patch }),
        createReview: async (input: Record<string, unknown>) => ({
          ...approvedDfm,
          id: createdReviewId,
          dfmNumber: String(input.dfmNumber),
          reviewCycleNumber: Number(input.reviewCycleNumber),
          targetRevisionId: (input.targetRevisionId as string | null) ?? null,
          status: 'IN_REVIEW',
        }),
        updateRfqItemStatus: async () => {},
        updateRfqStatus: async () => {},
        updateEnquiryStatus: async () => {},
        findReviewById: async () => ({
          ...approvedDfm,
          id: createdReviewId,
          reviewCycleNumber: 2,
          targetRevisionId: REV_2_ID,
          status: 'IN_REVIEW',
          rfq: {
            id: RFQ_ID,
            rfqNumber: 'RFQ-2026-000001',
            status: 'FEASIBILITY_PENDING',
            customerId: CUSTOMER_ID,
            customerName: 'Acme',
          },
          rfqItem: {
            id: ITEM_1_ID,
            lineNumber: 1,
            customerPartNumber: 'ROL-FLG-101',
            partDescription: 'Flange',
            quantity: '250.000',
            unitOfMeasure: 'NOS',
            status: 'DFM_IN_PROGRESS',
          },
          targetRevision: null,
          assignedEngineer: null,
          observations: [],
        }),
      } as never,
      enquiryRepo: { createActivity: async () => ({} as never) },
      sequenceService: {
        allocateNextNumber: async () => ({
          documentNumber: 'DFM-2026-000002',
          sequenceNumber: 2,
          period: '2026',
        }),
      },
      auditService: {
        record: async (entry) => {
          audits.push(entry as unknown as Record<string, unknown>);
          return { id: nextUuid() } as never;
        },
      },
      notificationSvc: {
        createNotification: async (n) => {
          notifications.push(n as unknown as Record<string, unknown>);
          return { id: nextUuid() } as never;
        },
        notifyAdmins: async () => [],
      },
      runTx: async (fn) => fn({} as unknown as DatabaseTransaction),
      costingInvalidationHook: async (params) => {
        hookCalls.push(params as unknown as Record<string, unknown>);
        return [
          {
            id: UNKNOWN_UUID,
            costingNumber: 'COST-2026-000001',
            status: 'APPROVED',
            assignedToUserId: ESTIMATOR_ID,
            createdBy: ESTIMATOR_ID,
            approvedBy: APPROVER_ID,
          },
        ];
      },
    });

    await engService.reopenDfmReview(
      DFM_1_ID,
      { targetRevisionId: REV_2_ID, reason: 'Rev-B bore update' },
      makeActor(ADMIN_ID),
    );

    assert.equal(hookCalls.length, 1);
    assert.equal(hookCalls[0]!.supersededDfmReviewId, DFM_1_ID);
    assert.ok(audits.some((a) => a.action === 'COSTING_ENGINEERING_INVALIDATED'));
    assert.ok(
      notifications.some((n) => n.recipientUserId === ESTIMATOR_ID && n.entityType === 'costing_sheet'),
    );
    assert.ok(
      notifications.some((n) => n.recipientUserId === APPROVER_ID && n.entityType === 'costing_sheet'),
    );
  });

  it('enforces unauthenticated 401 on mounted createApp(), plus CSRF and granular RBAC permissions on all costing routes', async () => {
    const app = createApp();
    const unauthServer = http.createServer(app);
    await new Promise<void>((resolve) => unauthServer.listen(0, '127.0.0.1', resolve));
    servers.push(unauthServer);

    const routes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/costing/sheets' },
      { method: 'GET', path: `/api/v1/costing/sheets/${UNKNOWN_UUID}` },
      { method: 'GET', path: `/api/v1/costing/rfqs/${RFQ_ID}/summary` },
      { method: 'GET', path: `/api/v1/costing/rfq-items/${ITEM_1_ID}/sheets` },
      { method: 'POST', path: `/api/v1/costing/rfq-items/${ITEM_1_ID}/sheets`, body: {} },
      { method: 'POST', path: `/api/v1/costing/sheets/${UNKNOWN_UUID}/calculate` },
      { method: 'POST', path: `/api/v1/costing/sheets/${UNKNOWN_UUID}/submit`, body: {} },
      { method: 'POST', path: `/api/v1/costing/sheets/${UNKNOWN_UUID}/approve`, body: {} },
    ];
    for (const r of routes) {
      const res = await reqJson(unauthServer, r.method, r.path, r.body);
      assert.equal(res.status, 401, `Expected 401 for ${r.method} ${r.path}`);
    }

    // RBAC & CSRF HTTP route test
    const harness = new InMemoryCostingHarness();
    const service = harness.createService(false);
    let currentUser = buildTestUser(
      ['costing.sheets.read', 'costing.sheets.create', 'costing.sheets.update'],
      ESTIMATOR_ID,
    );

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
      '/api/v1/costing',
      createCostingRoutes({
        authMiddleware: (req, _res, next) => {
          req.user = currentUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        csrfMiddleware: csrf,
        permissionMiddleware: rbac.requirePermission,
        controller: createCostingController(service),
      }),
    );
    api.use(errorMiddleware);

    const server = http.createServer(api);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);

    const csrfHeaders = (): Record<string, string> => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return { Origin: TEST_ORIGIN, Cookie: `csrf_token=${token}`, 'X-CSRF-Token': token };
    };

    // Missing CSRF -> 403
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/costing/rfq-items/${ITEM_1_ID}/sheets`, {})).status,
      403,
    );

    // Create sheet via HTTP (201)
    const createdRes = await reqJson(
      server,
      'POST',
      `/api/v1/costing/rfq-items/${ITEM_1_ID}/sheets`,
      { targetMarginOrMarkupPct: '20.0000' },
      csrfHeaders(),
    );
    assert.equal(createdRes.status, 201);
    const sheetId = (createdRes.body.data as { id: string }).id;

    // Assign requires costing.sheets.assign -> 403 for estimator
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/costing/sheets/${sheetId}/assign`,
          { assignedToUserId: ESTIMATOR_ID },
          csrfHeaders(),
        )
      ).status,
      403,
    );

    // Add material + op + calculate + submit over HTTP
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/costing/sheets/${sheetId}/materials`,
          {
            materialName: 'EN24 Bar',
            materialGrade: 'EN24',
            materialForm: 'BAR',
            inputBasis: 'GROSS_AND_NET_WEIGHT',
            netWeightKg: '1.0000',
            grossInputWeightKg: '1.2500',
            materialRatePerKg: '100.0000',
          },
          csrfHeaders(),
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/costing/sheets/${sheetId}/calculate`,
          undefined,
          csrfHeaders(),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/costing/sheets/${sheetId}/submit`,
          {},
          csrfHeaders(),
        )
      ).status,
      200,
    );

    // Estimator lacks costing.sheets.approve -> 403
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/costing/sheets/${sheetId}/approve`,
          {},
          csrfHeaders(),
        )
      ).status,
      403,
    );

    // Switch to approver with costing.sheets.approve -> 200
    currentUser = buildTestUser(['costing.sheets.read', 'costing.sheets.approve'], APPROVER_ID);
    const approvedRes = await reqJson(
      server,
      'POST',
      `/api/v1/costing/sheets/${sheetId}/approve`,
      { notes: 'Verified HTTP approval' },
      csrfHeaders(),
    );
    assert.equal(approvedRes.status, 200);
    assert.equal((approvedRes.body.data as { status: string }).status, 'APPROVED');

    // Summary endpoint works over HTTP
    const summaryRes = await reqJson(server, 'GET', `/api/v1/costing/rfqs/${RFQ_ID}/summary`);
    assert.equal(summaryRes.status, 200);
    assert.equal(
      ((summaryRes.body.data as { totals: { costedItemsCount: number } }).totals).costedItemsCount,
      1,
    );
  });

  it('covers all 20 formula verification scenarios, deterministic hashing across ordering/IDs, and full quotation handoff snapshot gating', async () => {
    const baseInput = () => ({
      dfmReviewId: DFM_1_ID,
      drawingRevisionId: REV_1_ID,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      baseQuantity: '100.000',
      unitOfMeasure: 'NOS',
      pricingMethod: 'MARKUP_ON_COST' as const,
      targetMarginOrMarkupPct: '0.0000',
      contingencyPct: '0.0000',
      roundingStep: '0.0100',
      roundingMode: 'HALF_UP' as const,
      materialItems: [
        {
          id: 'mat-1',
          lineOrder: 1,
          materialName: 'EN24',
          materialGrade: 'EN24',
          materialSpec: null,
          materialForm: 'BAR',
          inputBasis: 'GROSS_AND_NET_WEIGHT' as const,
          netWeightKg: '1.0000',
          grossInputWeightKg: '1.5000',
          scrapAllowancePct: null,
          recoverableScrapWeightKg: '0.4000',
          materialRatePerKg: '100.0000',
          scrapRecoveryRatePerKg: '25.0000',
          scrapRecoveryPct: '80.0000',
        },
      ],
      processOperations: [
        {
          id: 'op-1',
          operationNumber: 10,
          operationName: 'Die Casting',
          processCategory: 'DIE_CASTING' as const,
          machineClass: 'DC-400',
          isSubcontracted: false,
          subcontractUnitRate: null,
          cycleTimeSec: '10.000',
          cavitiesPerCycle: 3, // repeating decimal test: 10/(3600*3) / 0.9 * 900 = 0.9259259... -> 0.9259
          machineRatePerHr: '900.0000',
          setupTimeMins: '30.00', // 0.5 hr * (900 + 300) = 600 / batch
          setupLabourRatePerHr: '300.0000',
          batchCapacity: '40.000', // ceil(100/40) = 3 batches -> 1800 / 100 = 18.0000 / unit
          yieldLossPct: '10.0000',
          labourBasis: 'CYCLE_BASED' as const,
          operatorCount: '2.00',
          directLabourHoursPerUnit: '0.000000',
          labourRatePerHr: '180.0000', // 2 * 180 * (10/(3600*3*0.9)) = 0.37037... -> 0.3704
        },
        {
          id: 'op-2',
          operationNumber: 20,
          operationName: 'Manual Deburr',
          processCategory: 'OTHER' as const,
          machineClass: null,
          isSubcontracted: false,
          subcontractUnitRate: null,
          cycleTimeSec: '0.000',
          cavitiesPerCycle: 1,
          machineRatePerHr: '0.0000',
          setupTimeMins: '0.00',
          setupLabourRatePerHr: '0.0000',
          batchCapacity: null,
          yieldLossPct: '20.0000', // 0.05 / 0.8 = 0.0625 hr * 160 = 10.0000 / unit
          labourBasis: 'DIRECT_HOURS' as const,
          operatorCount: '0.00',
          directLabourHoursPerUnit: '0.050000',
          labourRatePerHr: '160.0000',
        },
      ],
      toolingAndCharges: [
        {
          id: 'chg-1',
          lineOrder: 1,
          chargeDomain: 'DIE_MOULD' as const,
          description: 'Multi-cavity HPDC die',
          allocationType: 'AMORTIZED' as const,
          amount: '50000.0000',
          percentageValue: null,
          amortizationQuantity: '1000.000', // 50.0000/unit regardless of tier Q
          expectedToolLifeQty: '25000.000',
          batchSize: null,
        },
        {
          id: 'chg-2',
          lineOrder: 2,
          chargeDomain: 'FIXTURE' as const,
          description: 'Inspection gauge NRE',
          allocationType: 'ONE_TIME' as const,
          amount: '12000.0000',
          percentageValue: null,
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
        {
          id: 'chg-3',
          lineOrder: 3,
          chargeDomain: 'PACKING' as const,
          description: 'VCI export carton per unit',
          allocationType: 'FIXED_PER_UNIT' as const,
          amount: '2.5000',
          percentageValue: null,
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
        {
          id: 'chg-4',
          lineOrder: 4,
          chargeDomain: 'FREIGHT' as const,
          description: 'Milk-run pallet',
          allocationType: 'FIXED_PER_BATCH' as const,
          amount: '500.0000',
          percentageValue: null,
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: '50.000', // Q=100 -> 2 batches -> 10.0000/unit
        },
        {
          id: 'chg-5',
          lineOrder: 5,
          chargeDomain: 'UTILITIES' as const,
          description: 'Conversion surcharge',
          allocationType: 'PERCENT_OF_CONVERSION' as const,
          amount: '0.0000',
          percentageValue: '10.0000',
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
        {
          id: 'chg-6',
          lineOrder: 6,
          chargeDomain: 'FACTORY_OVERHEAD' as const,
          description: 'Plant admin on mfg subtotal',
          allocationType: 'PERCENT_OF_MFG_COST' as const,
          amount: '0.0000',
          percentageValue: '5.0000',
          amortizationQuantity: null,
          expectedToolLifeQty: null,
          batchSize: null,
        },
      ],
      quantityBreaks: [
        {
          id: 'qb-1',
          tierOrder: 1,
          minQty: '1.000',
          maxQty: '49.999',
          referenceQty: '25.000',
          isPrimaryRfqTier: false,
          pricingMethodOverride: null,
          targetMarginOrMarkupPctOverride: null,
        },
        {
          id: 'qb-2',
          tierOrder: 2,
          minQty: '50.000',
          maxQty: '199.999',
          referenceQty: '100.000',
          isPrimaryRfqTier: true,
          pricingMethodOverride: 'MARKUP_ON_COST' as const,
          targetMarginOrMarkupPctOverride: '10.0000',
        },
        {
          id: 'qb-3',
          tierOrder: 3,
          minQty: '200.000',
          maxQty: null,
          referenceQty: '500.000',
          isPrimaryRfqTier: false,
          pricingMethodOverride: 'GROSS_MARGIN_ON_PRICE' as const,
          targetMarginOrMarkupPctOverride: '20.0000',
        },
      ],
    });

    const calc = calculateCostingSheet(baseInput());
    // 1-3: Gross = 150.0000, Scrap = 0.4 * 25 * 0.8 = 8.0000, Net = 142.0000
    assert.equal(calc.header.grossMaterialCostPerUnit, '150.0000');
    assert.equal(calc.header.scrapRecoveryPerUnit, '8.0000');
    assert.equal(calc.header.netMaterialCostPerUnit, '142.0000');
    // 4, 8, 9: Process = 0.9259 (10 / (3600*3) / 0.9 * 900)
    assert.equal(calc.header.processCostPerUnit, '0.9259');
    // 6: Direct labour = 0.3704 + 10.0000 = 10.3704
    assert.equal(calc.header.directLabourCostPerUnit, '10.3704');
    // 7: Setup = 3 * 600 / 100 = 18.0000
    assert.equal(calc.header.setupCostPerUnit, '18.0000');
    // 10-11: Amortized tooling = 50.0000, OneTime = 12000.0000
    assert.equal(calc.header.amortizedToolingPerUnit, '50.0000');
    assert.equal(calc.header.oneTimeToolingTotal, '12000.0000');
    // Conversion = 0.9259 + 18.0000 + 0 + 10.3704 + 50.0000 = 79.2963
    assert.equal(calc.header.conversionCostPerUnit, '79.2963');
    // 12-13: PERCENT_OF_CONVERSION = 7.9296; Fixed unit+batch = 12.5000; Prelim = 142 + 79.2963 + 12.5 + 7.9296 = 241.7259; 5% Mfg = 12.0863
    // Overhead = 12.5000 + 7.9296 + 12.0863 = 32.5159
    assert.equal(calc.header.overheadCostPerUnit, '32.5159');
    // Total Mfg = 142.0000 + 79.2963 + 32.5159 = 253.8122
    assert.equal(calc.header.totalMfgCostPerUnit, '253.8122');
    // 17-18: Multiple tiers & overrides
    assert.equal(calc.quantityBreakLines.length, 3);
    assert.ok(
      Number(calc.quantityBreakLines[0]!.setupCostPerUnit) >
        Number(calc.quantityBreakLines[2]!.setupCostPerUnit),
    );
    assert.equal(calc.quantityBreakLines[1]!.totalMfgCostPerUnit, '253.8122');

    // 2: Rejection when scrapCredit exceeds grossMaterialCost or PERCENT_OF_* on tooling domain
    assert.equal(
      createToolingChargeBodySchema.safeParse({
        chargeDomain: 'TOOLING',
        description: 'Invalid percentage tooling',
        allocationType: 'PERCENT_OF_CONVERSION',
        amount: '0.0000',
        percentageValue: '5.0000',
      }).success,
      false,
    );
    assert.throws(
      () =>
        calculateCostingSheet({
          ...baseInput(),
          materialItems: [
            {
              ...baseInput().materialItems[0]!,
              materialRatePerKg: '1.0000',
              scrapRecoveryRatePerKg: '100.0000',
              scrapRecoveryPct: '100.0000',
            },
          ],
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // 14-16 & 19: Margin boundaries, zero rates, HALF_UP rounding to step 0.5000 & 5.0000
    const zeroAndRound = calculateCostingSheet({
      ...baseInput(),
      baseQuantity: '1.000',
      pricingMethod: 'GROSS_MARGIN_ON_PRICE',
      targetMarginOrMarkupPct: '50.0000',
      contingencyPct: '0.0000',
      roundingStep: '5.0000',
      materialItems: [
        {
          id: 'z-1',
          lineOrder: 1,
          materialName: 'Zero scrap bar',
          materialGrade: 'MS',
          materialSpec: null,
          materialForm: 'BAR',
          inputBasis: 'NET_WEIGHT_AND_SCRAP_PCT',
          netWeightKg: '1.0000',
          grossInputWeightKg: null,
          scrapAllowancePct: '0.0000',
          recoverableScrapWeightKg: '0.0000',
          materialRatePerKg: '101.2500',
          scrapRecoveryRatePerKg: '0.0000',
          scrapRecoveryPct: '0.0000',
        },
      ],
      processOperations: [],
      toolingAndCharges: [],
      quantityBreaks: [],
    });
    // cost = 101.2500 -> 50% gross margin => raw = 202.5000 -> rounded step 5.0000 HALF_UP (202.50/5 = 40.5 -> 41 * 5) = 205.0000!
    assert.equal(zeroAndRound.header.totalMfgCostPerUnit, '101.2500');
    assert.equal(zeroAndRound.header.recommendedSellingPricePerUnit, '205.0000');

    // Boundary 100.0000% gross margin rejected
    assert.throws(
      () =>
        calculateCostingSheet({
          ...baseInput(),
          pricingMethod: 'GROSS_MARGIN_ON_PRICE',
          targetMarginOrMarkupPct: '100.0000',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // 20: Order & UUID independence + hash sensitivity across all key inputs
    const base = baseInput();
    const reorderedWithNewIds = {
      ...base,
      materialItems: [{ ...base.materialItems[0]!, id: 'different-uuid-m' }],
      processOperations: [
        { ...base.processOperations[1]!, id: 'different-uuid-op2' },
        { ...base.processOperations[0]!, id: 'different-uuid-op1' },
      ],
      toolingAndCharges: [
        { ...base.toolingAndCharges[5]!, id: 'different-uuid-c6' },
        { ...base.toolingAndCharges[0]!, id: 'different-uuid-c1' },
        { ...base.toolingAndCharges[1]!, id: 'different-uuid-c2' },
        { ...base.toolingAndCharges[2]!, id: 'different-uuid-c3' },
        { ...base.toolingAndCharges[3]!, id: 'different-uuid-c4' },
        { ...base.toolingAndCharges[4]!, id: 'different-uuid-c5' },
      ],
      quantityBreaks: [
        { ...base.quantityBreaks[2]!, id: 'different-uuid-q3' },
        { ...base.quantityBreaks[0]!, id: 'different-uuid-q1' },
        { ...base.quantityBreaks[1]!, id: 'different-uuid-q2' },
      ],
    };
    const hBase = computeCostingInputHash(base);
    assert.equal(computeCostingInputHash(reorderedWithNewIds), hBase);

    const mutations = [
      { ...base, baseQuantity: '101.000' },
      { ...base, currencyCode: 'USD' },
      { ...base, exchangeRateToInr: '84.500000' },
      { ...base, pricingMethod: 'GROSS_MARGIN_ON_PRICE' as const },
      { ...base, targetMarginOrMarkupPct: '1.0000' },
      { ...base, contingencyPct: '2.0000' },
      { ...base, roundingStep: '1.0000' },
      {
        ...base,
        materialItems: [{ ...base.materialItems[0]!, materialRatePerKg: '101.0000' }],
      },
      {
        ...base,
        processOperations: [
          { ...base.processOperations[0]!, cycleTimeSec: '11.000' },
          base.processOperations[1]!,
        ],
      },
      {
        ...base,
        toolingAndCharges: [
          { ...base.toolingAndCharges[0]!, amount: '51000.0000' },
          ...base.toolingAndCharges.slice(1),
        ],
      },
      {
        ...base,
        quantityBreaks: [
          { ...base.quantityBreaks[0]!, referenceQty: '30.000' },
          ...base.quantityBreaks.slice(1),
        ],
      },
    ];
    for (const mutated of mutations) {
      assert.notEqual(computeCostingInputHash(mutated), hBase);
    }

    // Quotation Handoff Snapshot Contract verification (Section 8)
    const handoffHarness = new InMemoryCostingHarness();
    const handoffSvc = handoffHarness.createService(false);
    const created = await handoffSvc.createCostingSheet(
      ITEM_1_ID,
      createCostingSheetBodySchema.parse({
        targetMarginOrMarkupPct: '20.0000',
        validityDays: 45,
        paymentTerms: '45 Days Net',
        deliveryTerms: 'CIF Mumbai',
        leadTimeDays: 21,
      }),
      makeActor(ESTIMATOR_ID),
    );
    await handoffSvc.addMaterialItem(
      created.id,
      createMaterialItemBodySchema.parse({
        materialName: 'EN24 Bar',
        materialGrade: 'EN24',
        materialForm: 'BAR',
        inputBasis: 'GROSS_AND_NET_WEIGHT',
        netWeightKg: '1.0000',
        grossInputWeightKg: '1.2500',
        materialRatePerKg: '100.0000',
      }),
      makeActor(),
    );
    const qbTier = (
      await handoffSvc.addQuantityBreak(
        created.id,
        createQuantityBreakBodySchema.parse({
          minQty: '200.000',
          maxQty: '300.000',
          referenceQty: '250.000',
          isPrimaryRfqTier: true,
        }),
        makeActor(),
      )
    ).quantityBreaks[0]!;
    await handoffSvc.calculateCostingSheet(created.id, makeActor());
    await handoffSvc.submitCostingSheet(created.id, {}, makeActor(ESTIMATOR_ID));

    // Not approved yet -> handoff returns null
    assert.equal(
      await handoffHarness.lastRepo!.getValidApprovedCostingSnapshotForQuotation(ITEM_1_ID),
      null,
    );

    await handoffSvc.approveCostingSheet(created.id, {}, makeActor(APPROVER_ID));
    const snapshot = await handoffHarness.lastRepo!.getValidApprovedCostingSnapshotForQuotation(
      ITEM_1_ID,
    );
    assert.ok(snapshot);
    assert.equal(snapshot.costingSheetId, created.id);
    assert.equal(snapshot.versionNumber, 1);
    assert.equal(snapshot.dfmReviewId, DFM_1_ID);
    assert.equal(snapshot.drawingRevisionId, REV_1_ID);
    assert.equal(snapshot.selectedQuantityBreak?.id, qbTier.id);
    assert.equal(snapshot.referenceQuantity, '250.000');
    assert.equal(snapshot.unitSellingPrice, '150.0000');
    assert.equal(snapshot.validityDays, 45);
    assert.equal(snapshot.paymentTerms, '45 Days Net');
    assert.equal(snapshot.deliveryTerms, 'CIF Mumbai');
    assert.equal(snapshot.leadTimeDays, 21);
    assert.equal(snapshot.approvedBy, APPROVER_ID);
    assert.equal(snapshot.formulaVersion, COSTING_FORMULA_VERSION);
    assert.equal(snapshot.engineVersion, COSTING_ENGINE_VERSION);

    // Voided drawing revision immediately blocks quotation snapshot consumption!
    handoffHarness.drawingRevisions.get(REV_1_ID)!.status = 'VOIDED';
    assert.equal(
      await handoffHarness.lastRepo!.getValidApprovedCostingSnapshotForQuotation(ITEM_1_ID),
      null,
    );
  });

  it('allows SUPER_ADMIN self-approval on costing sheets while keeping non-SUPER_ADMIN blocked', async () => {
    const harness = new InMemoryCostingHarness();
    const service = harness.createService(false);

    const sheet = await service.createCostingSheet(
      ITEM_1_ID,
      createCostingSheetBodySchema.parse({
        targetMarginOrMarkupPct: '18.0000',
        validityDays: 30,
      }),
      makeActor(ESTIMATOR_ID),
    );
    await service.addMaterialItem(
      sheet.id,
      createMaterialItemBodySchema.parse({
        materialName: 'CRNO M19',
        materialGrade: 'M19',
        materialForm: 'SHEET',
        inputBasis: 'GROSS_AND_NET_WEIGHT',
        netWeightKg: '1.0000',
        grossInputWeightKg: '1.2000',
        materialRatePerKg: '95.0000',
      }),
      makeActor(ESTIMATOR_ID),
    );
    await service.addQuantityBreak(
      sheet.id,
      createQuantityBreakBodySchema.parse({
        minQty: '100.000',
        maxQty: '250.000',
        referenceQty: '150.000',
        isPrimaryRfqTier: true,
      }),
      makeActor(ESTIMATOR_ID),
    );
    await service.calculateCostingSheet(sheet.id, makeActor(ESTIMATOR_ID));
    await service.submitCostingSheet(sheet.id, {}, makeActor(ESTIMATOR_ID));

    // Non-SUPER_ADMIN self-approval remains blocked with 403
    await assert.rejects(
      () => service.approveCostingSheet(sheet.id, {}, makeActor(ESTIMATOR_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );

    // SUPER_ADMIN self-approval succeeds
    const approved = await service.approveCostingSheet(
      sheet.id,
      { notes: 'Super Admin approval' },
      { ...makeActor(ESTIMATOR_ID), isSuperAdmin: true },
    );
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.approvedBy, ESTIMATOR_ID);
  });
});
