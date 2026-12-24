import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import express, { type RequestHandler } from 'express';
import { createApp } from '../app.js';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import {
  createDocumentSequenceService,
  DEFAULT_DOCUMENT_SEQUENCES,
} from '../modules/document-sequences/documentSequence.service.js';
import type {
  DocumentRepositoryContract,
  PersistedDocumentLinkRecord,
  PersistedDocumentRecord,
} from '../modules/documents/document.repository.js';
import { createDocumentService } from '../modules/documents/document.service.js';
import { createCommercialOwnershipRegistry } from '../modules/documents/ownershipAdapter.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';
import {
  createEngineeringController,
  createEngineeringRoutes,
  DFM_STATUS_TRANSITIONS,
  EngineeringRepository,
  EngineeringService,
  translateEngineeringDbError,
  validateDfmTransition,
  type CreateDfmObservationRepoInput,
  type CreateDfmReviewRepoInput,
  type CreateDrawingRevisionRepoInput,
  type DfmObservationRecord,
  type DfmQueueFilters,
  type DfmReviewRecord,
  type DfmReviewStatus,
  type DrawingRevisionRecord,
  type EngineeringRepositoryContract,
  type UpdateDfmObservationRepoInput,
  type UpdateDfmReviewRepoInput,
} from '../modules/engineering/index.js';
import {
  listDfmQueueQuerySchema,
  reopenDfmReviewBodySchema,
  resolveDfmObservationBodySchema,
  updateDfmAssessmentBodySchema,
} from '../modules/engineering/engineering.validation.js';
import type { CreateEnquiryActivityRepoInput, EnquiryRecord } from '../modules/enquiries/enquiry.repository.js';
import type { ActorContext } from '../modules/organization/organization.service.js';
import type { RfqItemRecord, RfqItemStatus, RfqRecord, RfqStatus } from '../modules/rfqs/rfq.repository.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

const ENGINEER_1_ID = '00000000-0000-4000-8000-000000000301';
const ENGINEER_2_ID = '00000000-0000-4000-8000-000000000302';
const APPROVER_ID = '00000000-0000-4000-8000-000000000303';
const DISABLED_ENG_ID = '00000000-0000-4000-8000-000000000304';
const COMMERCIAL_USER_ID = '00000000-0000-4000-8000-000000000305';
const SESSION_ID = '00000000-0000-4000-8000-000000000401';
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const ENQUIRY_ID = '33333333-3333-4333-8333-333333333331';
const RFQ_ID = '44444444-4444-4444-8444-444444444441';
const ITEM_1_ID = '55555555-5555-4555-8555-555555555551';
const ITEM_2_ID = '55555555-5555-4555-8555-555555555552';
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000009999';

const TEST_ORIGIN = 'http://localhost:5173';
const TEST_CSRF_SECRET = 'phase2e-test-csrf-secret-value-at-least-32-chars';

function makeActor(userId: string = ENGINEER_1_ID): ActorContext {
  return {
    userId,
    ipAddress: '127.0.0.1',
    userAgent: 'phase2e-test-agent',
  };
}

function buildTestUser(permissions: string[], userId: string = ENGINEER_1_ID): AuthenticatedUser {
  return {
    id: userId,
    email: 'engineer@rollamo.test',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-eng', code: 'CUSTOM_ENG', name: 'Configured Role' }],
    permissions,
  };
}

function buildPdfBytes(label = 'Rollamo Engineering Drawing Rev A'): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`, 'utf8');
}

function buildMultipartWithFields(
  fields: Record<string, string>,
  file: { filename: string; contentType: string; content: Buffer },
): { boundary: string; body: Buffer } {
  const boundary = `----RollamoPhase2EBoundary${Date.now()}${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8',
      ),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      'utf8',
    ),
  );
  chunks.push(file.content);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return { boundary, body: Buffer.concat(chunks) };
}

function createSqlCaptureDrizzle(options: { rows?: unknown[]; errorToThrow?: unknown } = {}) {
  const queries: Array<{ text: string; values: unknown[] }> = [];
  const fakeClient = {
    query(
      queryTextOrConfig: string | { text: string; values?: unknown[] },
      values?: unknown[],
    ) {
      const text =
        typeof queryTextOrConfig === 'string' ? queryTextOrConfig : queryTextOrConfig.text;
      const bound =
        values ??
        (typeof queryTextOrConfig === 'string' ? [] : (queryTextOrConfig.values ?? []));
      queries.push({ text, values: bound });
      if (options.errorToThrow) {
        return Promise.reject(options.errorToThrow);
      }
      return Promise.resolve({
        rows: options.rows ?? [],
        rowCount: options.rows?.length ?? 0,
      });
    },
  };

  const db = drizzle(fakeClient as never, { schema }) as unknown as DbExecutor;
  return { db, queries };
}

// ---------------------------------------------------------------------------
// Transactional In-Memory Engineering Harness (models locks, 23505, storage & rollback)
// ---------------------------------------------------------------------------

class InMemoryEngineeringHarness {
  users = new Map<string, { id: string; email: string; status: 'ACTIVE' | 'DISABLED' | 'LOCKED' }>();
  customers = new Map<string, { id: string; customerCode: string; name: string; isActive: boolean }>();
  enquiries = new Map<string, EnquiryRecord>();
  rfqs = new Map<string, RfqRecord>();
  rfqItems = new Map<string, RfqItemRecord>();
  reviews = new Map<string, DfmReviewRecord>();
  revisions = new Map<string, DrawingRevisionRecord>();
  observations = new Map<string, DfmObservationRecord>();
  documents = new Map<string, PersistedDocumentRecord>();
  documentLinks = new Map<string, PersistedDocumentLinkRecord>();
  activities: Array<{ id: string; enquiryId: string | null; summary: string; details: string | null }> = [];
  audits: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    previousValues?: Record<string, unknown> | null;
    updatedValues?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
  }> = [];
  notifications: Array<{ recipientUserId?: string; kind: 'user' | 'admins'; title: string; entityId?: string | null }> = [];
  sequences = new Map<
    string,
    {
      id: string;
      documentType: string;
      prefix: string;
      padding: number;
      nextNumber: number;
      resetCycle: 'CALENDAR_YEAR' | 'FINANCIAL_YEAR' | 'NONE';
      currentPeriod: string;
      isActive: boolean;
    }
  >();

  storage?: LocalStorageProvider;
  idCounter = 1;
  lockTrace: string[] = [];
  heldStorageLocks = new Set<string>();
  failOn:
    | 'sequence'
    | 'reviewCreate'
    | 'revisionCreate'
    | 'supersedeRevision'
    | 'observationUpdate'
    | 'approvalUpdate'
    | 'rfqSync'
    | 'enquirySync'
    | 'audit'
    | 'notification'
    | null = null;
  simulateUniqueViolation:
    | 'dfm_reviews_active_item_uq'
    | 'eng_draw_rev_active_series_uq'
    | null = null;

  constructor(options: { storage?: LocalStorageProvider; seedDfmSequence?: boolean } = {}) {
    this.storage = options.storage;
    const now = new Date('2026-05-01T10:00:00.000Z');

    this.users.set(ENGINEER_1_ID, { id: ENGINEER_1_ID, email: 'eng1@rollamo.test', status: 'ACTIVE' });
    this.users.set(ENGINEER_2_ID, { id: ENGINEER_2_ID, email: 'eng2@rollamo.test', status: 'ACTIVE' });
    this.users.set(APPROVER_ID, { id: APPROVER_ID, email: 'head@rollamo.test', status: 'ACTIVE' });
    this.users.set(DISABLED_ENG_ID, { id: DISABLED_ENG_ID, email: 'off@rollamo.test', status: 'DISABLED' });
    this.users.set(COMMERCIAL_USER_ID, { id: COMMERCIAL_USER_ID, email: 'sales@rollamo.test', status: 'ACTIVE' });

    this.customers.set(CUSTOMER_ID, {
      id: CUSTOMER_ID,
      customerCode: 'CUST-0001',
      name: 'Precision Stampings India',
      isActive: true,
    });

    this.enquiries.set(ENQUIRY_ID, {
      id: ENQUIRY_ID,
      enquiryNumber: 'ENQ-2026-000010',
      customerId: CUSTOMER_ID,
      contactId: null,
      subject: 'Progressive Stamping Die',
      description: null,
      source: 'EMAIL',
      priority: 'HIGH',
      status: 'RFQ_CREATED',
      assignedToUserId: COMMERCIAL_USER_ID,
      receivedAt: now,
      targetQuoteDate: null,
      closureReason: null,
      closedAt: null,
      closedByUserId: null,
      createdBy: COMMERCIAL_USER_ID,
      updatedBy: COMMERCIAL_USER_ID,
      createdAt: now,
      updatedAt: now,
    });

    this.rfqs.set(RFQ_ID, {
      id: RFQ_ID,
      rfqNumber: 'RFQ-2026-000020',
      customerRfqRef: 'PS-RFQ-20',
      customerId: CUSTOMER_ID,
      enquiryId: ENQUIRY_ID,
      contactId: null,
      rfqDate: now,
      submissionDeadline: new Date('2026-05-20T00:00:00.000Z'),
      status: 'UNDER_REVIEW',
      assignedToUserId: COMMERCIAL_USER_ID,
      commercialTerms: null,
      deliveryExpectations: null,
      currency: 'INR',
      createdBy: COMMERCIAL_USER_ID,
      updatedBy: COMMERCIAL_USER_ID,
      createdAt: now,
      updatedAt: now,
    });

    this.rfqItems.set(ITEM_1_ID, {
      id: ITEM_1_ID,
      rfqId: RFQ_ID,
      lineNumber: 1,
      customerPartNumber: 'PS-DIE-01',
      partName: 'Rotor Stator Die Shoe',
      description: 'Precision guide plate',
      materialSpec: 'CRNO M19',
      quantity: '50.000',
      uom: 'NOS',
      targetPrice: '1200.0000',
      toolingType: 'Progressive Die',
      technicalNotes: 'Zero burr tolerance',
      status: 'PENDING_REVIEW',
      createdAt: now,
      updatedAt: now,
    });

    this.rfqItems.set(ITEM_2_ID, {
      id: ITEM_2_ID,
      rfqId: RFQ_ID,
      lineNumber: 2,
      customerPartNumber: 'PS-DIE-02',
      partName: 'Bottom Bolster Plate',
      description: null,
      materialSpec: 'EN24',
      quantity: '10.000',
      uom: 'NOS',
      targetPrice: '850.0000',
      toolingType: 'Single Stage Die',
      technicalNotes: null,
      status: 'PENDING_REVIEW',
      createdAt: now,
      updatedAt: now,
    });

    if (options.seedDfmSequence !== false) {
      this.sequences.set('DFM_REVIEW', {
        id: '90000000-0000-4000-8000-000000000003',
        documentType: 'DFM_REVIEW',
        prefix: 'DFM',
        padding: 6,
        nextNumber: 1,
        resetCycle: 'CALENDAR_YEAR',
        currentPeriod: '2026',
        isActive: true,
      });
    }
  }

  private nextUuid(prefix: string): string {
    return `${prefix}-0000-4000-8000-${String(this.idCounter++).padStart(12, '0')}`;
  }

  private cloneState() {
    return structuredClone({
      enquiries: Array.from(this.enquiries.entries()),
      rfqs: Array.from(this.rfqs.entries()),
      rfqItems: Array.from(this.rfqItems.entries()),
      reviews: Array.from(this.reviews.entries()),
      revisions: Array.from(this.revisions.entries()),
      observations: Array.from(this.observations.entries()),
      documents: Array.from(this.documents.entries()),
      documentLinks: Array.from(this.documentLinks.entries()),
      activities: this.activities,
      audits: this.audits,
      sequences: Array.from(this.sequences.entries()),
      idCounter: this.idCounter,
    });
  }

  private restoreState(snap: ReturnType<InMemoryEngineeringHarness['cloneState']>) {
    this.enquiries = new Map(snap.enquiries);
    this.rfqs = new Map(snap.rfqs);
    this.rfqItems = new Map(snap.rfqItems);
    this.reviews = new Map(snap.reviews);
    this.revisions = new Map(snap.revisions);
    this.observations = new Map(snap.observations);
    this.documents = new Map(snap.documents);
    this.documentLinks = new Map(snap.documentLinks);
    this.activities = snap.activities;
    this.audits = snap.audits;
    this.sequences = new Map(snap.sequences);
    this.idCounter = snap.idCounter;
  }

  runTx = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
    const snap = this.cloneState();
    const fakeTx = { __tx: true } as unknown as DatabaseTransaction;
    try {
      return await fn(fakeTx);
    } catch (err) {
      this.restoreState(snap);
      throw err;
    }
  };

  createServices(options: { allowSelfApproval?: boolean } = {}) {
    const docRepo: DocumentRepositoryContract = {
      createAndLink: async (input) => {
        const docId = this.nextUuid('d0000000');
        const linkId = this.nextUuid('e0000000');
        const doc: PersistedDocumentRecord = {
          id: docId,
          originalFilename: input.originalFilename,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          uploadedBy: input.uploadedBy,
          uploadedAt: new Date(),
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        };
        const link: PersistedDocumentLinkRecord = {
          id: linkId,
          documentId: docId,
          customerId: input.ownerType === 'CUSTOMER' ? input.ownerId : null,
          enquiryId: input.ownerType === 'ENQUIRY' ? input.ownerId : null,
          rfqId: input.ownerType === 'RFQ' ? input.ownerId : null,
          rfqItemId: input.ownerType === 'RFQ_ITEM' ? input.ownerId : null,
          createdBy: input.uploadedBy,
          createdAt: new Date(),
        };
        this.documents.set(doc.id, doc);
        this.documentLinks.set(link.id, link);
        return { document: structuredClone(doc), link: structuredClone(link) };
      },
      listActiveByOwner: async (ownerType, ownerId, filters) => {
        const items = Array.from(this.documentLinks.values())
          .filter((l) => (ownerType === 'RFQ_ITEM' ? l.rfqItemId === ownerId : l.rfqId === ownerId))
          .map((l) => this.documents.get(l.documentId)!)
          .filter((d) => d && d.isActive)
          .map((d) => ({
            id: d.id,
            originalFilename: d.originalFilename,
            mimeType: d.mimeType,
            fileSizeBytes: d.fileSizeBytes,
            sha256Checksum: d.sha256Checksum,
            storageProvider: d.storageProvider,
            uploadedBy: d.uploadedBy,
            uploadedAt: d.uploadedAt,
            isActive: d.isActive,
            ownerType,
            ownerId,
          }));
        return {
          items: items.slice((filters.page - 1) * filters.limit, filters.page * filters.limit),
          meta: {
            page: filters.page,
            limit: filters.limit,
            total: items.length,
            totalPages: Math.max(1, Math.ceil(items.length / filters.limit)),
          },
        };
      },
      findActiveByOwnerAndDocumentId: async (ownerType, ownerId, documentId) => {
        const linked = Array.from(this.documentLinks.values()).find(
          (l) =>
            l.documentId === documentId &&
            (ownerType === 'RFQ_ITEM' ? l.rfqItemId === ownerId : l.rfqId === ownerId),
        );
        if (!linked) return null;
        const doc = this.documents.get(documentId);
        return doc && doc.isActive ? structuredClone(doc) : null;
      },
      findByIdForUpdate: async (documentId) => {
        const d = this.documents.get(documentId);
        return d ? structuredClone(d) : null;
      },
      countLinksForDocument: async (documentId) =>
        Array.from(this.documentLinks.values()).filter((l) => l.documentId === documentId).length,
      hasEngineeringRevisionReference: async (documentId) =>
        Array.from(this.revisions.values()).some(
          (r) =>
            r.documentId === documentId &&
            (r.status !== 'VOIDED' ||
              Array.from(this.reviews.values()).some((rev) => rev.targetRevisionId === r.id) ||
              Array.from(this.observations.values()).some((obs) => obs.drawingRevisionId === r.id)),
        ),
      softDeleteDocument: async (documentId, deletedBy) => {
        const d = this.documents.get(documentId);
        if (!d || !d.isActive) return null;
        const updated = { ...d, isActive: false, deletedAt: new Date(), deletedBy };
        this.documents.set(documentId, updated);
        return structuredClone(updated);
      },
      listSoftDeletedDocuments: async () => [],
      listAllStorageKeys: async () =>
        Array.from(this.documents.values()).map((d) => d.storageKey),
      existsByStorageKey: async (key) =>
        Array.from(this.documents.values()).some((d) => d.storageKey === key),
      acquireReconciliationAdvisoryLock: async () => true,
      tryAcquireObjectAdvisoryLock: async (storageKey) => {
        this.lockTrace.push(`advisory:X:${storageKey}`);
        return !this.heldStorageLocks.has(storageKey);
      },
      tryAcquireObjectSharedAdvisoryLock: async () => true,
    };

    const ownershipRegistry = createCommercialOwnershipRegistry(undefined, {
      RFQ_ITEM: {
        ownerType: 'RFQ_ITEM',
        resolveAndVerify: async (ctx) => {
          const item = this.rfqItems.get(ctx.ownerId);
          if (!item) return null;
          const rfq = this.rfqs.get(item.rfqId);
          if (!rfq) return null;
          const isRevisionFlow = ctx.purpose === 'DRAWING_REVISION_UPLOAD';
          let isUploadAllowed = true;
          let uploadBlockedReason: string | null = null;
          if (rfq.status === 'CLOSED' || rfq.status === 'CANCELLED') {
            isUploadAllowed = false;
            uploadBlockedReason = `Parent RFQ is ${rfq.status}`;
          } else if (item.status === 'CANCELLED') {
            isUploadAllowed = false;
            uploadBlockedReason = 'Item is CANCELLED';
          } else if (isRevisionFlow) {
            if (rfq.status === 'QUOTED' || item.status === 'COSTED' || item.status === 'QUOTED') {
              isUploadAllowed = false;
              uploadBlockedReason = 'Item/RFQ is already costed or quoted';
            }
          } else if (
            rfq.status === 'COSTING_READY' ||
            rfq.status === 'QUOTED' ||
            item.status === 'DFM_APPROVED' ||
            item.status === 'COSTED' ||
            item.status === 'QUOTED'
          ) {
            isUploadAllowed = false;
            uploadBlockedReason = 'Use engineering drawing revision workflow';
          }
          return {
            ownerType: 'RFQ_ITEM',
            ownerId: item.id,
            customerId: rfq.customerId,
            enquiryId: rfq.enquiryId,
            rfqId: rfq.id,
            isUploadAllowed,
            uploadBlockedReason,
          };
        },
      },
    });

    const documentSvc = createDocumentService({
      docRepo,
      ownershipRegistry,
      defaultStorageProvider: this.storage,
      auditService: {
        record: async (input) => {
          this.audits.push({
            id: this.nextUuid('88888888'),
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? {},
          });
          return {
            id: 'a',
            actorUserId: input.actorUserId ?? null,
            actorEmail: null,
            action: input.action,
            module: input.module,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? {},
            ipAddress: null,
            userAgent: null,
            createdAt: new Date(),
          };
        },
      },
      runInTransaction: this.runTx,
    });

    const engRepo: EngineeringRepositoryContract = {
      findRfqItemScopeHint: async (rfqItemId) => {
        const item = this.rfqItems.get(rfqItemId);
        if (!item) return null;
        const rfq = this.rfqs.get(item.rfqId);
        if (!rfq) return null;
        return { rfqId: rfq.id, enquiryId: rfq.enquiryId };
      },
      findReviewScopeHint: async (reviewId) => {
        const review = this.reviews.get(reviewId);
        if (!review) return null;
        const rfq = this.rfqs.get(review.rfqId);
        if (!rfq) return null;
        return { rfqId: rfq.id, rfqItemId: review.rfqItemId, enquiryId: rfq.enquiryId };
      },
      findEnquiryForUpdate: async (enquiryId) => {
        this.lockTrace.push(`enquiries:FOR_UPDATE:${enquiryId}`);
        const e = this.enquiries.get(enquiryId);
        return e
          ? {
              id: e.id,
              enquiryNumber: e.enquiryNumber,
              status: e.status,
              assignedToUserId: e.assignedToUserId,
            }
          : null;
      },
      updateEnquiryStatus: async (enquiryId, status, updatedBy) => {
        if (this.failOn === 'enquirySync') throw new Error('Simulated enquiry status sync failure');
        const e = this.enquiries.get(enquiryId);
        if (!e) throw ApiError.notFound('Enquiry not found');
        this.enquiries.set(enquiryId, { ...e, status, updatedBy, updatedAt: new Date() });
      },
      findRfqForUpdate: async (rfqId) => {
        this.lockTrace.push(`rfqs:FOR_UPDATE:${rfqId}`);
        const r = this.rfqs.get(rfqId);
        return r ? structuredClone(r) : null;
      },
      updateRfqStatus: async (rfqId, status, updatedBy) => {
        if (this.failOn === 'rfqSync') throw new Error('Simulated RFQ status sync failure');
        const r = this.rfqs.get(rfqId);
        if (!r) throw ApiError.notFound('RFQ not found');
        const updated = { ...r, status, updatedBy, updatedAt: new Date() };
        this.rfqs.set(rfqId, updated);
        return structuredClone(updated);
      },
      findRfqItemForUpdate: async (rfqItemId) => {
        this.lockTrace.push(`rfq_items:FOR_UPDATE:${rfqItemId}`);
        const it = this.rfqItems.get(rfqItemId);
        return it ? structuredClone(it) : null;
      },
      listRfqItemsForRfq: async (rfqId) =>
        Array.from(this.rfqItems.values())
          .filter((i) => i.rfqId === rfqId)
          .sort((a, b) => a.lineNumber - b.lineNumber),
      updateRfqItemStatus: async (rfqItemId, status: RfqItemStatus) => {
        const it = this.rfqItems.get(rfqItemId);
        if (!it) throw ApiError.notFound('RFQ item not found');
        const updated = { ...it, status, updatedAt: new Date() };
        this.rfqItems.set(rfqItemId, updated);
        return structuredClone(updated);
      },
      findUserByIdForShare: async (userId) => {
        this.lockTrace.push(`users:FOR_SHARE:${userId}`);
        const u = this.users.get(userId);
        return u ? { ...u } : null;
      },
      listQueue: async (filters: DfmQueueFilters) => {
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        let rows = Array.from(this.rfqItems.values())
          .filter((it) => it.status !== 'CANCELLED')
          .map((it) => {
            const rfq = this.rfqs.get(it.rfqId)!;
            const customer = this.customers.get(rfq.customerId)!;
            const enquiry = rfq.enquiryId ? this.enquiries.get(rfq.enquiryId) : null;
            const active = Array.from(this.reviews.values()).find(
              (r) =>
                r.rfqItemId === it.id &&
                !['APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED'].includes(r.status),
            );
            const eng = active?.assignedEngineerId
              ? this.users.get(active.assignedEngineerId)
              : null;
            return {
              rfqItemId: it.id,
              rfqId: rfq.id,
              rfqNumber: rfq.rfqNumber,
              rfqStatus: rfq.status,
              rfqDate: rfq.rfqDate,
              submissionDeadline: rfq.submissionDeadline,
              lineNumber: it.lineNumber,
              customerPartNumber: it.customerPartNumber,
              partName: it.partName,
              materialSpec: it.materialSpec,
              quantity: it.quantity,
              uom: it.uom,
              toolingType: it.toolingType,
              itemStatus: it.status,
              customer: {
                id: customer.id,
                customerCode: customer.customerCode,
                name: customer.name,
              },
              enquiry: enquiry
                ? { id: enquiry.id, enquiryNumber: enquiry.enquiryNumber, status: enquiry.status }
                : null,
              activeReview: active
                ? {
                    id: active.id,
                    dfmNumber: active.dfmNumber,
                    reviewCycleNumber: active.reviewCycleNumber,
                    status: active.status,
                    riskLevel: active.riskLevel,
                    feasibilityOutcome: active.feasibilityOutcome,
                    assignedEngineer: eng ? { id: eng.id, email: eng.email } : null,
                    createdAt: active.createdAt,
                  }
                : null,
            };
          });

        if (filters.rfqId) rows = rows.filter((r) => r.rfqId === filters.rfqId);
        if (filters.rfqStatus) rows = rows.filter((r) => r.rfqStatus === filters.rfqStatus);
        else rows = rows.filter((r) => r.rfqStatus !== 'CLOSED' && r.rfqStatus !== 'CANCELLED');
        if (filters.itemStatus) rows = rows.filter((r) => r.itemStatus === filters.itemStatus);
        if (filters.reviewStatus) {
          rows = rows.filter((r) => r.activeReview?.status === filters.reviewStatus);
        }
        if (filters.unassignedOnly) {
          rows = rows.filter((r) => !r.activeReview?.assignedEngineer);
        } else if (filters.assignedEngineerId) {
          rows = rows.filter(
            (r) => r.activeReview?.assignedEngineer?.id === filters.assignedEngineerId,
          );
        }
        if (filters.search?.trim()) {
          const term = filters.search.trim().toLowerCase();
          rows = rows.filter(
            (r) =>
              r.rfqNumber.toLowerCase().includes(term) ||
              r.customer.name.toLowerCase().includes(term) ||
              r.customerPartNumber.toLowerCase().includes(term) ||
              r.partName.toLowerCase().includes(term) ||
              (r.activeReview?.dfmNumber.toLowerCase().includes(term) ?? false),
          );
        }

        const total = rows.length;
        return {
          items: rows.slice((page - 1) * limit, page * limit),
          meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
        };
      },
      getItemContext: async (rfqItemId) => {
        const item = this.rfqItems.get(rfqItemId);
        if (!item) return null;
        const rfq = this.rfqs.get(item.rfqId)!;
        const customer = this.customers.get(rfq.customerId)!;
        const enquiry = rfq.enquiryId ? this.enquiries.get(rfq.enquiryId) : null;
        const revs = await engRepo.listDrawingRevisions(rfqItemId);
        const reviews = Array.from(this.reviews.values())
          .filter((r) => r.rfqItemId === rfqItemId)
          .sort((a, b) => b.reviewCycleNumber - a.reviewCycleNumber);
        const active = reviews.find(
          (r) => !['APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED'].includes(r.status),
        );
        return {
          item: structuredClone(item),
          rfq: {
            id: rfq.id,
            rfqNumber: rfq.rfqNumber,
            customerRfqRef: rfq.customerRfqRef,
            status: rfq.status,
            rfqDate: rfq.rfqDate,
            submissionDeadline: rfq.submissionDeadline,
            currency: rfq.currency,
            assignedToUserId: rfq.assignedToUserId,
            enquiryId: rfq.enquiryId,
          },
          customer: {
            id: customer.id,
            customerCode: customer.customerCode,
            name: customer.name,
            isActive: customer.isActive,
          },
          enquiry: enquiry
            ? {
                id: enquiry.id,
                enquiryNumber: enquiry.enquiryNumber,
                subject: enquiry.subject,
                status: enquiry.status,
                assignedToUserId: enquiry.assignedToUserId,
              }
            : null,
          drawingRevisions: revs,
          reviews,
          activeReview: active ? await engRepo.findReviewById(active.id) : null,
        };
      },
      findReviewById: async (reviewId) => {
        const rev = this.reviews.get(reviewId);
        if (!rev) return null;
        const eng = rev.assignedEngineerId ? this.users.get(rev.assignedEngineerId) : null;
        const target = rev.targetRevisionId
          ? await engRepo.findDrawingRevisionById(rev.rfqItemId, rev.targetRevisionId)
          : null;
        const obs = await engRepo.listObservations(rev.id);
        return {
          ...structuredClone(rev),
          assignedEngineer: eng ? { id: eng.id, email: eng.email } : null,
          targetRevision: target,
          observations: obs,
        };
      },
      findReviewByIdForUpdate: async (reviewId) => {
        this.lockTrace.push(`dfm_reviews:FOR_UPDATE:${reviewId}`);
        const r = this.reviews.get(reviewId);
        return r ? structuredClone(r) : null;
      },
      findActiveReviewByItemForUpdate: async (rfqItemId) => {
        const r = Array.from(this.reviews.values()).find(
          (rev) =>
            rev.rfqItemId === rfqItemId &&
            !['APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED'].includes(rev.status),
        );
        return r ? structuredClone(r) : null;
      },
      findMaxReviewCycleForItem: async (rfqItemId) => {
        let max = 0;
        for (const r of this.reviews.values()) {
          if (r.rfqItemId === rfqItemId && r.reviewCycleNumber > max) max = r.reviewCycleNumber;
        }
        return max;
      },
      createReview: async (input: CreateDfmReviewRepoInput) => {
        if (this.failOn === 'reviewCreate') throw new Error('Simulated DFM review insert failure');
        if (this.simulateUniqueViolation === 'dfm_reviews_active_item_uq') {
          translateEngineeringDbError({ code: '23505', constraint: 'dfm_reviews_active_item_uq' });
        }
        const now = new Date();
        const created: DfmReviewRecord = {
          id: this.nextUuid('a1111111'),
          dfmNumber: input.dfmNumber,
          rfqId: input.rfqId,
          rfqItemId: input.rfqItemId,
          reviewCycleNumber: input.reviewCycleNumber,
          targetRevisionId: input.targetRevisionId,
          noDrawingWaiverReason: input.noDrawingWaiverReason,
          supersedesReviewId: input.supersedesReviewId,
          status: input.status,
          assignedEngineerId: input.assignedEngineerId,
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
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
          createdAt: now,
          updatedAt: now,
        };
        this.reviews.set(created.id, created);
        return structuredClone(created);
      },
      updateReview: async (reviewId, input: UpdateDfmReviewRepoInput) => {
        if (this.failOn === 'approvalUpdate' && input.status === 'APPROVED') {
          throw new Error('Simulated approval update failure');
        }
        const existing = this.reviews.get(reviewId);
        if (!existing) throw ApiError.notFound('DFM review not found');
        const updated: DfmReviewRecord = { ...existing, ...input, updatedAt: new Date() };
        this.reviews.set(reviewId, updated);
        return structuredClone(updated);
      },
      listDrawingRevisions: async (rfqItemId) =>
        Array.from(this.revisions.values())
          .filter((r) => r.rfqItemId === rfqItemId)
          .sort((a, b) => a.seriesKey.localeCompare(b.seriesKey) || b.revisionNumber - a.revisionNumber)
          .map((r) => {
            const doc = this.documents.get(r.documentId);
            return {
              ...structuredClone(r),
              document: doc
                ? {
                    id: doc.id,
                    originalFilename: doc.originalFilename,
                    mimeType: doc.mimeType,
                    fileSizeBytes: doc.fileSizeBytes,
                    sha256Checksum: doc.sha256Checksum,
                    isActive: doc.isActive,
                  }
                : null,
            };
          }),
      findDrawingRevisionById: async (rfqItemId, revisionId) => {
        const r = this.revisions.get(revisionId);
        if (!r || r.rfqItemId !== rfqItemId) return null;
        const doc = this.documents.get(r.documentId);
        return {
          ...structuredClone(r),
          document: doc
            ? {
                id: doc.id,
                originalFilename: doc.originalFilename,
                mimeType: doc.mimeType,
                fileSizeBytes: doc.fileSizeBytes,
                sha256Checksum: doc.sha256Checksum,
                isActive: doc.isActive,
              }
            : null,
        };
      },
      findDrawingRevisionByIdForUpdate: async (rfqItemId, revisionId) => {
        this.lockTrace.push(`engineering_drawing_revisions:FOR_UPDATE:${revisionId}`);
        const r = this.revisions.get(revisionId);
        return r && r.rfqItemId === rfqItemId ? structuredClone(r) : null;
      },
      findSeriesRevisionsForUpdate: async (rfqItemId, seriesKey) => {
        this.lockTrace.push(`engineering_drawing_revisions:SERIES_FOR_UPDATE:${seriesKey}`);
        return Array.from(this.revisions.values())
          .filter((r) => r.rfqItemId === rfqItemId && r.seriesKey === seriesKey)
          .sort((a, b) => b.revisionNumber - a.revisionNumber)
          .map((r) => structuredClone(r));
      },
      findDocumentLinkedToItemForShare: async (rfqItemId, documentId) => {
        const link = Array.from(this.documentLinks.values()).find(
          (l) => l.rfqItemId === rfqItemId && l.documentId === documentId,
        );
        if (!link) return null;
        const doc = this.documents.get(documentId);
        return doc
          ? { id: doc.id, isActive: doc.isActive, originalFilename: doc.originalFilename }
          : null;
      },
      findRevisionByDocumentIdForShare: async (documentId) => {
        const rev = Array.from(this.revisions.values()).find((r) => r.documentId === documentId);
        return rev ? { id: rev.id } : null;
      },
      createDrawingRevision: async (input: CreateDrawingRevisionRepoInput) => {
        if (this.failOn === 'revisionCreate') throw new Error('Simulated drawing revision insert failure');
        if (this.simulateUniqueViolation === 'eng_draw_rev_active_series_uq') {
          translateEngineeringDbError({ code: '23505', constraint: 'eng_draw_rev_active_series_uq' });
        }
        const now = new Date();
        const rev: DrawingRevisionRecord = {
          id: this.nextUuid('b2222222'),
          rfqItemId: input.rfqItemId,
          documentId: input.documentId,
          seriesKey: input.seriesKey,
          drawingType: input.drawingType,
          revisionCode: input.revisionCode,
          revisionNumber: input.revisionNumber,
          status: 'ACTIVE',
          supersededByRevisionId: null,
          changeSummary: input.changeSummary,
          isCustomerSupplied: input.isCustomerSupplied,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        };
        this.revisions.set(rev.id, rev);
        return structuredClone(rev);
      },
      supersedeDrawingRevision: async (revisionId, supersededByRevisionId, updatedBy) => {
        if (this.failOn === 'supersedeRevision') {
          throw new Error('Simulated revision supersession failure');
        }
        const r = this.revisions.get(revisionId);
        if (!r) throw ApiError.notFound('Drawing revision not found');
        const updated = {
          ...r,
          status: 'SUPERSEDED' as const,
          supersededByRevisionId,
          updatedBy,
          updatedAt: new Date(),
        };
        this.revisions.set(revisionId, updated);
        return structuredClone(updated);
      },
      voidDrawingRevision: async (revisionId, updatedBy) => {
        const r = this.revisions.get(revisionId);
        if (!r) throw ApiError.notFound('Drawing revision not found');
        const updated = { ...r, status: 'VOIDED' as const, updatedBy, updatedAt: new Date() };
        this.revisions.set(revisionId, updated);
        return structuredClone(updated);
      },
      isRevisionReferencedByAnyReviewOrObservation: async (revisionId) =>
        Array.from(this.reviews.values()).some((r) => r.targetRevisionId === revisionId) ||
        Array.from(this.observations.values()).some((o) => o.drawingRevisionId === revisionId),
      listObservations: async (reviewId) =>
        Array.from(this.observations.values())
          .filter((o) => o.dfmReviewId === reviewId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((o) => structuredClone(o)),
      findObservationByIdForUpdate: async (reviewId, observationId) => {
        const obs = this.observations.get(observationId);
        return obs && obs.dfmReviewId === reviewId ? structuredClone(obs) : null;
      },
      createObservation: async (input: CreateDfmObservationRepoInput) => {
        const now = new Date();
        const created: DfmObservationRecord = {
          id: this.nextUuid('c3333333'),
          dfmReviewId: input.dfmReviewId,
          rfqItemId: input.rfqItemId,
          drawingRevisionId: input.drawingRevisionId,
          category: input.category,
          severity: input.severity,
          title: input.title,
          description: input.description,
          requiresCustomerClarification: input.requiresCustomerClarification,
          resolutionStatus: 'OPEN',
          resolutionNotes: null,
          resolvedAt: null,
          resolvedBy: null,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        };
        this.observations.set(created.id, created);
        return structuredClone(created);
      },
      updateObservation: async (reviewId, observationId, input: UpdateDfmObservationRepoInput) => {
        if (this.failOn === 'observationUpdate') {
          throw new Error('Simulated observation update failure');
        }
        const obs = this.observations.get(observationId);
        if (!obs || obs.dfmReviewId !== reviewId) throw ApiError.notFound('DFM observation not found');
        const updated = { ...obs, ...input, updatedAt: new Date() };
        this.observations.set(observationId, updated);
        return structuredClone(updated);
      },
    };

    const sequenceService = createDocumentSequenceService({
      sequenceRepo: {
        list: async () => [],
        findByType: async () => null,
        findByTypeForUpdate: async (docType) => {
          if (this.failOn === 'sequence') throw new Error('Simulated sequence lock failure');
          this.lockTrace.push(`document_sequences:FOR_UPDATE:${docType}`);
          const s = this.sequences.get(docType);
          return s
            ? {
                ...s,
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
              }
            : null;
        },
        upsert: async () => {
          throw new Error('Unexpected implicit sequence creation');
        },
        advanceSequence: async (id, nextPeriod, nextNumber) => {
          for (const s of this.sequences.values()) {
            if (s.id === id) {
              s.currentPeriod = nextPeriod;
              s.nextNumber = nextNumber;
              return {
                ...s,
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
              };
            }
          }
          throw ApiError.notFound('Sequence not found');
        },
      },
      now: () => new Date('2026-05-02T00:00:00.000Z'),
    });

    const service = new EngineeringService({
      engRepo,
      enquiryRepo: {
        createActivity: async (input: CreateEnquiryActivityRepoInput) => {
          const rec = {
            id: this.nextUuid('f4444444'),
            enquiryId: input.enquiryId,
            rfqId: null,
            activityType: input.activityType,
            summary: input.summary,
            details: input.details ?? null,
            occurredAt: new Date(),
            createdByUserId: input.createdByUserId,
            createdByEmail: null,
            createdAt: new Date(),
          };
          this.activities.push(rec);
          return rec;
        },
      },
      sequenceService,
      documentSvc,
      auditService: {
        record: async (input) => {
          if (this.failOn === 'audit') throw new Error('Simulated audit log failure');
          const id = this.nextUuid('88888888');
          this.audits.push({
            id,
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? {},
          });
          return {
            id,
            actorUserId: input.actorUserId ?? null,
            actorEmail: null,
            action: input.action,
            module: input.module,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? {},
            ipAddress: null,
            userAgent: null,
            createdAt: new Date(),
          };
        },
      },
      notificationSvc: {
        createNotification: async (input) => {
          if (this.failOn === 'notification') throw new Error('Simulated Socket/DB notify failure');
          this.notifications.push({
            kind: 'user',
            recipientUserId: input.recipientUserId,
            title: input.title,
            entityId: input.entityId ?? null,
          });
          return {
            id: 'notif-1',
            recipientUserId: input.recipientUserId,
            category: input.category ?? 'SYSTEM',
            title: input.title,
            message: input.message,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
            isRead: false,
            readAt: null,
            createdAt: new Date(),
          };
        },
        notifyAdmins: async (input) => {
          if (this.failOn === 'notification') throw new Error('Simulated admin notify failure');
          this.notifications.push({
            kind: 'admins',
            title: input.title,
            entityId: input.entityId ?? null,
          });
          return [];
        },
      },
      runTx: this.runTx,
      allowSelfApproval: options.allowSelfApproval,
    });

    return { service, engRepo, documentSvc };
  }
}

describe('Phase 2E.1 — Engineering & DFM Drizzle Schema, Migration 0006, Sequence & RBAC', () => {
  it('defines engineering enums, tables, composite FKs, partial unique indexes, check constraints, and relations', () => {
    assert.deepEqual(schema.dfmReviewStatusEnum.enumValues, [
      'DRAFT',
      'IN_REVIEW',
      'CLARIFICATION_REQUIRED',
      'SUBMITTED_FOR_APPROVAL',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
      'SUPERSEDED',
    ]);
    assert.deepEqual(schema.drawingRevisionStatusEnum.enumValues, ['ACTIVE', 'SUPERSEDED', 'VOIDED']);

    const revCfg = getTableConfig(schema.engineeringDrawingRevisions);
    assert.equal(revCfg.name, 'engineering_drawing_revisions');
    assert.ok(revCfg.uniqueConstraints.some((u) => u.name === 'eng_draw_rev_document_uq'));
    assert.ok(revCfg.uniqueConstraints.some((u) => u.name === 'eng_draw_rev_series_num_uq'));
    assert.ok(revCfg.uniqueConstraints.some((u) => u.name === 'eng_draw_rev_series_code_uq'));
    const activeSeriesIdx = revCfg.indexes.find((i) => i.config.name === 'eng_draw_rev_active_series_uq');
    assert.equal(activeSeriesIdx?.config.unique, true);
    assert.ok(activeSeriesIdx?.config.where);
    assert.ok(revCfg.checks.some((c) => c.name === 'eng_draw_rev_supersession_consistency_chk'));
    assert.ok(revCfg.checks.some((c) => c.name === 'eng_draw_rev_no_self_supersede_chk'));

    const reviewCfg = getTableConfig(schema.dfmReviews);
    assert.equal(reviewCfg.name, 'dfm_reviews');
    assert.ok(reviewCfg.uniqueConstraints.some((u) => u.name === 'dfm_reviews_dfm_number_uq'));
    assert.ok(reviewCfg.uniqueConstraints.some((u) => u.name === 'dfm_reviews_item_cycle_uq'));
    assert.ok(reviewCfg.foreignKeys.some((fk) => fk.getName() === 'dfm_reviews_rfq_item_fk'));
    assert.ok(reviewCfg.foreignKeys.some((fk) => fk.getName() === 'dfm_reviews_target_revision_fk'));
    const activeReviewIdx = reviewCfg.indexes.find((i) => i.config.name === 'dfm_reviews_active_item_uq');
    assert.equal(activeReviewIdx?.config.unique, true);
    assert.ok(reviewCfg.checks.some((c) => c.name === 'dfm_reviews_approval_consistency_chk'));
    assert.ok(reviewCfg.checks.some((c) => c.name === 'dfm_reviews_rejection_reason_chk'));
    assert.ok(reviewCfg.checks.some((c) => c.name === 'dfm_reviews_submission_consistency_chk'));

    const obsCfg = getTableConfig(schema.dfmObservations);
    assert.equal(obsCfg.name, 'dfm_observations');
    assert.ok(obsCfg.foreignKeys.some((fk) => fk.getName() === 'dfm_observations_review_item_fk'));
    assert.ok(obsCfg.foreignKeys.some((fk) => fk.getName() === 'dfm_observations_revision_item_fk'));
    assert.ok(obsCfg.checks.some((c) => c.name === 'dfm_observations_waive_notes_chk'));

    assert.ok(schema.engineeringDrawingRevisionsRelations);
    assert.ok(schema.dfmReviewsRelations);
    assert.ok(schema.dfmObservationsRelations);
  });

  it('verifies additive 0006 migration, journal/snapshot chain, DFM_REVIEW sequence, and engineering.dfm.assign permission', async () => {
    const migrationsDir = path.resolve('src/database/migrations');
    const journal = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; tag: string }> };

    assert.ok(journal.entries.length >= 7);
    assert.deepEqual(
      journal.entries.slice(0, 7).map((entry) => ({ idx: entry.idx, tag: entry.tag })),
      [
        { idx: 0, tag: '0000_slim_fallen_one' },
        { idx: 1, tag: '0001_phase1_erp_admin' },
        { idx: 2, tag: '0002_vendor_management' },
        { idx: 3, tag: '0003_phase2a_commercial_foundation' },
        { idx: 4, tag: '0004_phase2c_document_lifecycle' },
        { idx: 5, tag: '0005_phase2d_enquiry_rfq_conversion_guard' },
        { idx: 6, tag: '0006_phase2e_engineering_dfm' },
      ],
    );

    const sqlContent = await fs.readFile(
      path.join(migrationsDir, '0006_phase2e_engineering_dfm.sql'),
      'utf8',
    );
    assert.match(sqlContent, /CREATE TABLE "dfm_reviews"/);
    assert.match(sqlContent, /CREATE TABLE "engineering_drawing_revisions"/);
    assert.match(sqlContent, /CREATE TABLE "dfm_observations"/);
    assert.match(sqlContent, /CREATE UNIQUE INDEX "dfm_reviews_active_item_uq"/);
    assert.match(sqlContent, /CREATE UNIQUE INDEX "eng_draw_rev_active_series_uq"/);

    assert.deepEqual(
      DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === 'DFM_REVIEW'),
      { documentType: 'DFM_REVIEW', prefix: 'DFM', padding: 6, resetCycle: 'CALENDAR_YEAR' },
    );

    const engKeys = INITIAL_PERMISSIONS.filter((p) => p.module === 'engineering').map((p) => p.key);
    assert.deepEqual(engKeys.sort(), [
      'engineering.dfm.approve',
      'engineering.dfm.assign',
      'engineering.dfm.create',
      'engineering.dfm.read',
      'engineering.dfm.update',
    ]);

    // Ensure engineering.dfm.assign was NOT broadly granted to non-admin roles
    for (const role of INITIAL_ROLES) {
      if (role.permissionKeys !== '*') {
        assert.equal((role.permissionKeys as readonly string[]).includes('engineering.dfm.assign'), false);
      }
    }
  });

  it('verifies EngineeringRepository SQL generation, parameterized queue filters, and PG error translation', async () => {
    const repo = new EngineeringRepository();
    const { db, queries } = createSqlCaptureDrizzle({ rows: [[0]] });

    await repo.listQueue(
      {
        page: 2,
        limit: 10,
        search: '100%_DIE',
        rfqId: RFQ_ID,
        riskLevel: 'HIGH',
        unassignedOnly: true,
        sortBy: 'submissionDeadline',
        sortOrder: 'asc',
      },
      db,
    );
    assert.equal(queries.length, 2);
    assert.ok(queries[0]!.values.includes('%100\\%\\_DIE%'));
    assert.ok(queries[0]!.values.includes(RFQ_ID));
    assert.match(queries[1]!.text, /order by "rfqs"\."submission_deadline" asc/i);

    const { db: lockDb, queries: lockQueries } = createSqlCaptureDrizzle({ rows: [] });
    await repo.findEnquiryForUpdate(ENQUIRY_ID, lockDb);
    await repo.findRfqForUpdate(RFQ_ID, lockDb);
    await repo.findRfqItemForUpdate(ITEM_1_ID, lockDb);
    await repo.findReviewByIdForUpdate(UNKNOWN_UUID, lockDb);
    await repo.findSeriesRevisionsForUpdate(ITEM_1_ID, 'CUSTOMER_2D_DRAWING', lockDb);
    for (const q of lockQueries) {
      assert.match(q.text, /for update/i);
    }

    assert.throws(
      () => translateEngineeringDbError({ code: '23505', constraint: 'dfm_reviews_active_item_uq' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () => translateEngineeringDbError({ code: '23503', constraint: 'dfm_reviews_target_revision_fk' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    assert.throws(
      () => translateEngineeringDbError({ code: '23514', constraint: 'dfm_observations_waive_notes_chk' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });
});

describe('Phase 2E.2 — Validation, Lifecycle Matrix, Revision Series, Observations & Reopening', () => {
  const tempDirs: string[] = [];
  after(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('enforces decimal-string validation, observation waiver rationale, and full DFM transition matrix', () => {
    assert.equal(
      updateDfmAssessmentBodySchema.safeParse({ estimatedPressTonnage: 120.5 }).success,
      false,
    );
    assert.equal(
      updateDfmAssessmentBodySchema.safeParse({ materialThicknessMm: '1.250' }).success,
      true,
    );
    assert.equal(updateDfmAssessmentBodySchema.safeParse({}).success, false);
    assert.equal(
      resolveDfmObservationBodySchema.safeParse({ resolutionStatus: 'WAIVED' }).success,
      false,
    );
    assert.equal(
      resolveDfmObservationBodySchema.safeParse({
        resolutionStatus: 'WAIVED',
        resolutionNotes: 'Accepted by tool design lead with tolerance margin',
      }).success,
      true,
    );
    assert.equal(
      reopenDfmReviewBodySchema.safeParse({ targetRevisionId: UNKNOWN_UUID, reason: 'Rev B arrived' })
        .success,
      true,
    );
    assert.equal(
      listDfmQueueQuerySchema.safeParse({ unassignedOnly: 'true', assignedEngineerId: ENGINEER_1_ID })
        .success,
      false,
    );

    const allStatuses: DfmReviewStatus[] = [
      'DRAFT',
      'IN_REVIEW',
      'CLARIFICATION_REQUIRED',
      'SUBMITTED_FOR_APPROVAL',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
      'SUPERSEDED',
    ];
    for (const from of allStatuses) {
      for (const to of allStatuses) {
        const allowed = DFM_STATUS_TRANSITIONS[from].includes(to);
        if (allowed) {
          assert.doesNotThrow(() => validateDfmTransition(from, to));
        } else {
          assert.throws(
            () => validateDfmTransition(from, to),
            (err: unknown) => err instanceof ApiError && err.statusCode === 409,
          );
        }
      }
    }
  });

  it('executes complete DFM workflow: start -> series revisions -> observations -> clarification -> submit -> reject -> cycle 2 approve -> COSTING_READY sync', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rollamo-phase2e-svc-'));
    tempDirs.push(dir);
    const storage = new LocalStorageProvider({ storageRoot: dir, skipRootPolicyValidation: true });
    const harness = new InMemoryEngineeringHarness({ storage });
    const { service } = harness.createServices();

    // Start DFM on Item 1 -> Item 1 becomes DFM_IN_PROGRESS, RFQ becomes FEASIBILITY_PENDING, Enquiry becomes DFM_PENDING
    const review1 = await service.startDfmReview(
      ITEM_1_ID,
      { assignedEngineerId: ENGINEER_1_ID },
      makeActor(ENGINEER_1_ID),
    );
    assert.equal(review1.dfmNumber, 'DFM-2026-000001');
    assert.equal(review1.reviewCycleNumber, 1);
    assert.equal(review1.status, 'DRAFT');
    assert.equal(harness.rfqItems.get(ITEM_1_ID)!.status, 'DFM_IN_PROGRESS');
    assert.equal(harness.rfqs.get(RFQ_ID)!.status, 'FEASIBILITY_PENDING');
    assert.equal(harness.enquiries.get(ENQUIRY_ID)!.status, 'DFM_PENDING');

    // Duplicate active review on same item rejected (409)
    await assert.rejects(
      () => service.startDfmReview(ITEM_1_ID, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Canonical lock order verified: enquiries -> rfqs -> rfq_items -> users -> document_sequences
    const enqIdx = harness.lockTrace.findIndex((t) => t.startsWith('enquiries:'));
    const rfqIdx = harness.lockTrace.findIndex((t) => t.startsWith('rfqs:'));
    const itemIdx = harness.lockTrace.findIndex((t) => t.startsWith('rfq_items:'));
    const seqIdx = harness.lockTrace.findIndex((t) => t.startsWith('document_sequences:'));
    assert.ok(enqIdx >= 0 && enqIdx < rfqIdx && rfqIdx < itemIdx && itemIdx < seqIdx);

    // Move DRAFT -> IN_REVIEW & reassign
    await service.startReviewExecution(review1.id, { notes: 'Reviewing progressive strip' }, makeActor());
    await service.assignDfmReview(review1.id, { assignedEngineerId: ENGINEER_2_ID }, makeActor());
    assert.ok(harness.notifications.some((n) => n.recipientUserId === ENGINEER_2_ID && n.title === 'DFM Review Assigned'));

    // Register 2 drawing series simultaneously: 2D Rev A + 3D Rev 1, then supersede 2D Rev A with Rev B
    const prepDoc = async (filename: string) => {
      const storageKey = storage.generateStorageKey();
      const bytes = buildPdfBytes(filename);
      const tmp = await storage.createTempFile();
      await fs.writeFile(tmp.tempPath, bytes);
      await storage.createPendingMarker(storageKey);
      await storage.commitTempFile(tmp.tempPath, storageKey);
      return {
        originalFilename: filename,
        mimeType: 'application/pdf',
        fileSizeBytes: bytes.length,
        sha256Checksum: '0'.repeat(64),
        storageProvider: 'local' as const,
        storageKey,
      };
    };

    const rev2dA = await service.persistUploadedDrawingRevision(
      ITEM_1_ID,
      await prepDoc('part1-revA.pdf'),
      { seriesKey: 'CUSTOMER_2D_DRAWING', drawingType: '2D_PDF', revisionCode: 'Rev-A', changeSummary: 'Initial 2D', isCustomerSupplied: true },
      makeActor(),
    );
    const rev3d1 = await service.persistUploadedDrawingRevision(
      ITEM_1_ID,
      await prepDoc('part1-3d.pdf'),
      { seriesKey: 'CUSTOMER_3D_MODEL', drawingType: '3D_STEP', revisionCode: '1.0', changeSummary: 'Initial 3D', isCustomerSupplied: true },
      makeActor(),
    );
    const rev2dB = await service.persistUploadedDrawingRevision(
      ITEM_1_ID,
      await prepDoc('part1-revB.pdf'),
      { seriesKey: 'CUSTOMER_2D_DRAWING', drawingType: '2D_PDF', revisionCode: 'Rev-B', changeSummary: 'Updated bend tolerance', isCustomerSupplied: true },
      makeActor(),
    );

    // Same series superseded, unrelated series remains ACTIVE!
    assert.equal(harness.revisions.get(rev2dA.id)!.status, 'SUPERSEDED');
    assert.equal(harness.revisions.get(rev2dA.id)!.supersededByRevisionId, rev2dB.id);
    assert.equal(harness.revisions.get(rev2dB.id)!.status, 'ACTIVE');
    assert.equal(harness.revisions.get(rev2dB.id)!.revisionNumber, 2);
    assert.equal(harness.revisions.get(rev3d1.id)!.status, 'ACTIVE');

    // Observations + Clarification loop
    const critObs = await service.createObservation(
      review1.id,
      {
        drawingRevisionId: rev2dB.id,
        category: 'TOLERANCE',
        severity: 'CRITICAL',
        title: 'Slot punch edge distance too small',
        description: 'Minimum 2.5mm required vs 1.2mm drawn',
        requiresCustomerClarification: true,
      },
      makeActor(ENGINEER_2_ID),
    );
    await service.requestClarification(
      review1.id,
      { reason: 'Need customer confirmation on slot edge distance' },
      makeActor(ENGINEER_2_ID),
    );
    assert.ok(harness.notifications.some((n) => n.recipientUserId === COMMERCIAL_USER_ID && n.title === 'DFM Clarification Required'));

    // Cannot resume without resolving clarification observation or supplying explicit notes
    await assert.rejects(
      () => service.resumeReviewAfterClarification(review1.id, {}, makeActor(ENGINEER_2_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Update assessment fields + address observation + resume
    await service.resolveObservation(
      review1.id,
      critObs.id,
      { resolutionStatus: 'ADDRESSED', resolutionNotes: 'Customer approved 2.5mm slot relief' },
      makeActor(ENGINEER_2_ID),
    );
    await service.resumeReviewAfterClarification(review1.id, {}, makeActor(ENGINEER_2_ID));

    await service.updateDfmAssessment(
      review1.id,
      {
        targetRevisionId: rev2dB.id,
        feasibilityOutcome: 'NOT_FEASIBLE',
        recommendedMaterial: 'CRNO M19',
        recommendedProcess: 'Progressive Stamping',
        materialThicknessMm: '0.500',
        estimatedPressTonnage: '110.00',
        vmcRequired: true,
        wireCutRequired: true,
        riskLevel: 'HIGH',
        engineeringSummary: 'Initial strip layout not feasible without redesign',
      },
      makeActor(ENGINEER_2_ID),
    );

    await service.submitDfmReview(review1.id, {}, makeActor(ENGINEER_2_ID));

    // Assessment edits blocked while SUBMITTED_FOR_APPROVAL
    await assert.rejects(
      () => service.updateDfmAssessment(review1.id, { riskLevel: 'LOW' }, makeActor(ENGINEER_2_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Self-approval blocked AND NOT_FEASIBLE cannot be approved
    await assert.rejects(
      () => service.approveDfmReview(review1.id, {}, makeActor(APPROVER_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Reject cycle 1 -> preserves history, item reverts to PENDING_REVIEW
    const rejected = await service.rejectDfmReview(
      review1.id,
      { reason: 'Redesign required per DFM review 1' },
      makeActor(APPROVER_ID),
    );
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(harness.rfqItems.get(ITEM_1_ID)!.status, 'PENDING_REVIEW');

    // Start Cycle 2 -> FEASIBLE -> Submit -> Approver approves -> Item 1 becomes DFM_APPROVED, RFQ still FEASIBILITY_PENDING (Item 2 incomplete)
    const review2 = await service.startDfmReview(
      ITEM_1_ID,
      { assignedEngineerId: ENGINEER_2_ID, targetRevisionId: rev2dB.id },
      makeActor(ENGINEER_2_ID),
    );
    assert.equal(review2.reviewCycleNumber, 2);
    await service.startReviewExecution(review2.id, {}, makeActor(ENGINEER_2_ID));
    await service.updateDfmAssessment(
      review2.id,
      {
        feasibilityOutcome: 'FEASIBLE',
        recommendedMaterial: 'CRNO M19',
        recommendedProcess: 'Progressive Stamping',
        riskLevel: 'MEDIUM',
        engineeringSummary: 'Revised 2-up strip feasible on 125T press',
      },
      makeActor(ENGINEER_2_ID),
    );
    await service.submitDfmReview(review2.id, {}, makeActor(ENGINEER_2_ID));

    // Submit self-approval blocked
    await assert.rejects(
      () => service.approveDfmReview(review2.id, {}, makeActor(ENGINEER_2_ID)),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    const approved1 = await service.approveDfmReview(review2.id, {}, makeActor(APPROVER_ID));
    assert.equal(approved1.status, 'APPROVED');
    assert.equal(harness.rfqItems.get(ITEM_1_ID)!.status, 'DFM_APPROVED');
    assert.equal(harness.rfqs.get(RFQ_ID)!.status, 'FEASIBILITY_PENDING'); // Item 2 still pending

    // Approve Item 2 -> all active items DFM_APPROVED -> RFQ moves COSTING_READY, Enquiry moves COSTING_PENDING!
    const revItem2 = await service.startDfmReview(
      ITEM_2_ID,
      { assignedEngineerId: ENGINEER_1_ID, noDrawingWaiverReason: 'Standard bolster plate per catalog spec' },
      makeActor(ENGINEER_1_ID),
    );
    await service.startReviewExecution(revItem2.id, {}, makeActor(ENGINEER_1_ID));
    await service.updateDfmAssessment(
      revItem2.id,
      {
        feasibilityOutcome: 'FEASIBLE',
        recommendedMaterial: 'EN24',
        recommendedProcess: 'CNC Milling & Grinding',
        riskLevel: 'LOW',
        engineeringSummary: 'Standard machining feasible',
      },
      makeActor(ENGINEER_1_ID),
    );
    await service.submitDfmReview(revItem2.id, {}, makeActor(ENGINEER_1_ID));
    await service.approveDfmReview(revItem2.id, {}, makeActor(APPROVER_ID));

    assert.equal(harness.rfqItems.get(ITEM_2_ID)!.status, 'DFM_APPROVED');
    assert.equal(harness.rfqs.get(RFQ_ID)!.status, 'COSTING_READY');
    assert.equal(harness.enquiries.get(ENQUIRY_ID)!.status, 'COSTING_PENDING');

    // Voiding referenced revision rejected (409)
    await assert.rejects(
      () => service.voidDrawingRevision(ITEM_1_ID, rev2dB.id, { reason: 'Cannot void' }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Controlled reopening after approval: upload Rev C, then reopen review2 -> review2 SUPERSEDED, review3 IN_REVIEW, RFQ reverts COSTING_READY -> FEASIBILITY_PENDING
    const rev2dC = await service.persistUploadedDrawingRevision(
      ITEM_1_ID,
      await prepDoc('part1-revC.pdf'),
      { seriesKey: 'CUSTOMER_2D_DRAWING', drawingType: '2D_PDF', revisionCode: 'Rev-C', changeSummary: 'Customer EC-102 flatness', isCustomerSupplied: true },
      makeActor(ENGINEER_2_ID),
    );

    const reopened = await service.reopenDfmReview(
      review2.id,
      { targetRevisionId: rev2dC.id, reason: 'EC-102 flatness tolerance tightened' },
      makeActor(APPROVER_ID),
    );
    assert.equal(reopened.reviewCycleNumber, 3);
    assert.equal(reopened.status, 'IN_REVIEW');
    assert.equal(reopened.supersedesReviewId, review2.id);
    assert.equal(harness.reviews.get(review2.id)!.status, 'SUPERSEDED');
    assert.equal(harness.rfqItems.get(ITEM_1_ID)!.status, 'DFM_IN_PROGRESS');
    assert.equal(harness.rfqs.get(RFQ_ID)!.status, 'FEASIBILITY_PENDING');
    assert.equal(harness.enquiries.get(ENQUIRY_ID)!.status, 'DFM_PENDING');
    assert.ok(harness.notifications.some((n) => n.kind === 'admins' && n.title === 'Engineering Reopened After Costing Ready'));
  });

  it('rolls back every multi-entity write across failure stages, handles 23505 concurrency races, and isolates post-commit notifications', async () => {
    for (const stage of [
      'sequence',
      'reviewCreate',
      'rfqSync',
      'enquirySync',
      'audit',
    ] as const) {
      const h = new InMemoryEngineeringHarness();
      const { service } = h.createServices();
      h.failOn = stage;

      await assert.rejects(() => service.startDfmReview(ITEM_1_ID, {}, makeActor()));
      assert.equal(h.reviews.size, 0, `Stage ${stage} leaked DFM review`);
      assert.equal(h.rfqItems.get(ITEM_1_ID)!.status, 'PENDING_REVIEW', `Stage ${stage} leaked item status`);
      assert.equal(h.rfqs.get(RFQ_ID)!.status, 'UNDER_REVIEW', `Stage ${stage} leaked RFQ status`);
      assert.equal(h.enquiries.get(ENQUIRY_ID)!.status, 'RFQ_CREATED', `Stage ${stage} leaked enquiry status`);
      assert.equal(h.sequences.get('DFM_REVIEW')!.nextNumber, 1, `Stage ${stage} leaked sequence`);
      assert.equal(h.audits.length, 0, `Stage ${stage} leaked audit`);
    }

    // Simulated 23505 partial unique constraint collision returns 409 and rolls back sequence
    const raceHarness = new InMemoryEngineeringHarness();
    const { service: raceSvc } = raceHarness.createServices();
    raceHarness.simulateUniqueViolation = 'dfm_reviews_active_item_uq';
    await assert.rejects(
      () => raceSvc.startDfmReview(ITEM_1_ID, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.equal(raceHarness.sequences.get('DFM_REVIEW')!.nextNumber, 1);

    // Storage compensation on drawing revision DB insert failure leaves 0 permanent files behind
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rollamo-phase2e-comp-'));
    tempDirs.push(dir);
    const storage = new LocalStorageProvider({ storageRoot: dir, skipRootPolicyValidation: true });
    const compHarness = new InMemoryEngineeringHarness({ storage });
    const { service: compSvc } = compHarness.createServices();
    const tmp = await storage.createTempFile();
    const bytes = buildPdfBytes('Compensation Test');
    const storageKey = storage.generateStorageKey();
    await fs.writeFile(tmp.tempPath, bytes);
    await storage.createPendingMarker(storageKey);
    await storage.commitTempFile(tmp.tempPath, storageKey);
    compHarness.failOn = 'revisionCreate';

    await assert.rejects(() =>
      compSvc.persistUploadedDrawingRevision(
        ITEM_1_ID,
        {
          originalFilename: 'fail.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: bytes.length,
          sha256Checksum: '0'.repeat(64),
          storageProvider: 'local',
          storageKey,
        },
        { seriesKey: 'CUSTOMER_2D_DRAWING', drawingType: '2D_PDF', revisionCode: 'Rev-A', isCustomerSupplied: true },
        makeActor(),
      ),
    );
    assert.equal((await storage.listStoredObjects()).length, 0);
    assert.equal(compHarness.documents.size, 0);

    // Notification failure after commit must NOT fail or falsely report rollback of committed business tx
    const notifyHarness = new InMemoryEngineeringHarness();
    const { service: notifySvc } = notifyHarness.createServices();
    notifyHarness.failOn = 'notification';
    const createdWithNotifyErr = await notifySvc.startDfmReview(
      ITEM_1_ID,
      { assignedEngineerId: ENGINEER_2_ID },
      makeActor(ENGINEER_1_ID),
    );
    assert.equal(createdWithNotifyErr.dfmNumber, 'DFM-2026-000001');
    assert.equal(notifyHarness.reviews.size, 1);
  });
});

describe('Phase 2E.3 — Mounted HTTP Routes, CSRF, Granular RBAC, Combined Document Perms & Retention', () => {
  const servers: http.Server[] = [];
  const tempDirs: string[] = [];

  after(async () => {
    for (const s of servers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  async function reqJson(
    server: http.Server,
    method: string,
    urlPath: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const res = await fetch(`http://127.0.0.1:${addr.port}${urlPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  }

  it('rejects unauthenticated requests across all /api/v1/engineering endpoints on real createApp()', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);

    const routes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/engineering/dfm/queue' },
      { method: 'GET', path: `/api/v1/engineering/items/${ITEM_1_ID}/dfm-context` },
      { method: 'POST', path: `/api/v1/engineering/items/${ITEM_1_ID}/dfm-reviews`, body: {} },
      { method: 'GET', path: `/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions` },
      { method: 'POST', path: `/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/upload` },
      { method: 'GET', path: `/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/${UNKNOWN_UUID}/download` },
      { method: 'GET', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}` },
      { method: 'PATCH', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/assignee`, body: { assignedEngineerId: null } },
      { method: 'PATCH', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/assessment`, body: { riskLevel: 'LOW' } },
      { method: 'POST', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/submit`, body: {} },
      { method: 'POST', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/approve`, body: {} },
      { method: 'POST', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/reject`, body: { reason: 'No' } },
      { method: 'POST', path: `/api/v1/engineering/dfm-reviews/${UNKNOWN_UUID}/reopen`, body: { targetRevisionId: UNKNOWN_UUID, reason: 'Rev B' } },
    ];

    for (const r of routes) {
      const res = await reqJson(server, r.method, r.path, r.body);
      assert.equal(res.status, 401, `Expected 401 on ${r.method} ${r.path}`);
    }
  });

  it('enforces CSRF, granular RBAC permissions, combined doc permissions, and checksum-verified drawing download', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rollamo-phase2e-http-'));
    tempDirs.push(dir);
    const storage = new LocalStorageProvider({ storageRoot: dir, skipRootPolicyValidation: true });
    const harness = new InMemoryEngineeringHarness({ storage });
    const { service } = harness.createServices();

    let currentUser: AuthenticatedUser = buildTestUser([
      'engineering.dfm.read',
      'engineering.dfm.create',
      'engineering.dfm.update',
      'engineering.dfm.assign',
      'engineering.dfm.approve',
      'documents.files.read',
      'documents.files.upload',
    ]);

    const rbac = createRbacMiddleware({ securityEventRepo: { record: async () => {} } });
    const csrf = createCsrfMiddleware({
      getAllowedOrigins: () => [TEST_ORIGIN],
      getCsrfCookieName: () => 'csrf_token',
      getCsrfHeaderName: () => 'x-csrf-token',
      getCsrfSecret: () => TEST_CSRF_SECRET,
      getRefreshCookieName: () => 'refresh_token',
      securityEventRepo: { record: async () => {} },
    });

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/v1/engineering',
      createEngineeringRoutes({
        authMiddleware: (req, _res, next) => {
          req.user = currentUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        csrfMiddleware: csrf,
        permissionMiddleware: rbac.requirePermission,
        allPermissionsMiddleware: rbac.requireAllPermissions,
        controller: createEngineeringController(service),
      }),
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);

    const csrfHeaders = (): Record<string, string> => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return { Origin: TEST_ORIGIN, Cookie: `csrf_token=${token}`, 'X-CSRF-Token': token };
    };

    // CSRF rejection without token
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/items/${ITEM_1_ID}/dfm-reviews`, {})).status,
      403,
    );

    // Queue & Start DFM over HTTP
    const queueRes = await reqJson(server, 'GET', '/api/v1/engineering/dfm/queue');
    assert.equal(queueRes.status, 200);
    assert.equal((queueRes.body.data as unknown[]).length, 2);

    const startRes = await reqJson(
      server,
      'POST',
      `/api/v1/engineering/items/${ITEM_1_ID}/dfm-reviews`,
      {},
      csrfHeaders(),
    );
    assert.equal(startRes.status, 201);
    const reviewId = (startRes.body.data as { id: string }).id;

    // Combined permission check on drawing upload: engineering.dfm.update WITHOUT documents.files.upload -> 403!
    const pdfPayload = buildPdfBytes('HTTP Drawing Rev 1');
    const mp = buildMultipartWithFields(
      {
        seriesKey: 'CUSTOMER_2D_DRAWING',
        drawingType: '2D_PDF',
        revisionCode: 'Rev-1',
        changeSummary: 'HTTP upload test',
      },
      { filename: 'http-rev1.pdf', contentType: 'application/pdf', content: pdfPayload },
    );

    currentUser = buildTestUser(['engineering.dfm.update']);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const missingDocUploadPerm = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/upload`,
      {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
        body: new Uint8Array(mp.body),
      },
    );
    assert.equal(missingDocUploadPerm.status, 403);

    // Combined permissions succeed -> 201 + streaming download requires BOTH engineering.dfm.read + documents.files.read
    currentUser = buildTestUser(['engineering.dfm.update', 'documents.files.upload']);
    const uploadOk = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/upload`,
      {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
        body: new Uint8Array(mp.body),
      },
    );
    assert.equal(uploadOk.status, 201);
    const uploadedRev = (await uploadOk.json()) as { data: { id: string } };
    const revisionId = uploadedRev.data.id;

    currentUser = buildTestUser(['engineering.dfm.read']); // missing documents.files.read
    const missingDocReadPerm = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/${revisionId}/download`,
    );
    assert.equal(missingDocReadPerm.status, 403);

    currentUser = buildTestUser(['engineering.dfm.read', 'documents.files.read']);
    const downloadOk = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/${revisionId}/download`,
    );
    assert.equal(downloadOk.status, 200);
    const downloadedBuf = Buffer.from(await downloadOk.arrayBuffer());
    assert.equal(downloadedBuf.equals(pdfPayload), true);

    // Granular RBAC on assign & approve
    currentUser = buildTestUser(['engineering.dfm.update']);
    assert.equal(
      (await reqJson(server, 'PATCH', `/api/v1/engineering/dfm-reviews/${reviewId}/assignee`, { assignedEngineerId: ENGINEER_2_ID }, csrfHeaders())).status,
      403,
    );
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/approve`, {}, csrfHeaders())).status,
      403,
    );
    currentUser = buildTestUser(['engineering.dfm.assign']);
    assert.equal(
      (await reqJson(server, 'PATCH', `/api/v1/engineering/dfm-reviews/${reviewId}/assignee`, { assignedEngineerId: ENGINEER_2_ID }, csrfHeaders())).status,
      200,
    );
  });

  it('allows SUPER_ADMIN self-approval on DFM reviews over HTTP while keeping non-SUPER_ADMIN blocked', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rollamo-phase2e-sa-'));
    tempDirs.push(dir);
    const storage = new LocalStorageProvider({ storageRoot: dir, skipRootPolicyValidation: true });
    const harness = new InMemoryEngineeringHarness({ storage });
    const { service } = harness.createServices();

    const saBaseUser = buildTestUser(
      [
        'engineering.dfm.read',
        'engineering.dfm.create',
        'engineering.dfm.update',
        'engineering.dfm.approve',
      ],
      ENGINEER_1_ID,
    );
    let currentUser: AuthenticatedUser = saBaseUser;

    const rbac = createRbacMiddleware({ securityEventRepo: { record: async () => {} } });
    const csrf = createCsrfMiddleware({
      getAllowedOrigins: () => [TEST_ORIGIN],
      getCsrfCookieName: () => 'csrf_token',
      getCsrfHeaderName: () => 'x-csrf-token',
      getCsrfSecret: () => TEST_CSRF_SECRET,
      getRefreshCookieName: () => 'refresh_token',
      securityEventRepo: { record: async () => {} },
    });

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/v1/engineering',
      createEngineeringRoutes({
        authMiddleware: (req, _res, next) => {
          req.user = currentUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        csrfMiddleware: csrf,
        permissionMiddleware: rbac.requirePermission,
        allPermissionsMiddleware: rbac.requireAllPermissions,
        controller: createEngineeringController(service),
      }),
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);

    const csrfHeaders = (): Record<string, string> => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return { Origin: TEST_ORIGIN, Cookie: `csrf_token=${token}`, 'X-CSRF-Token': token };
    };

    // Start, assess, and submit DFM review as ENGINEER_1_ID
    const review = await service.startDfmReview(
      ITEM_2_ID,
      { assignedEngineerId: ENGINEER_1_ID, noDrawingWaiverReason: 'Catalog standard fixture' },
      makeActor(ENGINEER_1_ID),
    );
    await service.startReviewExecution(review.id, {}, makeActor(ENGINEER_1_ID));
    await service.updateDfmAssessment(
      review.id,
      {
        feasibilityOutcome: 'FEASIBLE',
        recommendedMaterial: 'EN24',
        recommendedProcess: 'CNC Milling',
        riskLevel: 'LOW',
        engineeringSummary: 'Feasible for CNC milling',
      },
      makeActor(ENGINEER_1_ID),
    );
    await service.submitDfmReview(review.id, {}, makeActor(ENGINEER_1_ID));

    // Non-SUPER_ADMIN self-approval still blocked with 409
    const blockedRes = await reqJson(
      server,
      'POST',
      `/api/v1/engineering/dfm-reviews/${review.id}/approve`,
      {},
      csrfHeaders(),
    );
    assert.equal(blockedRes.status, 409);

    // SUPER_ADMIN self-approval succeeds with 200
    currentUser = {
      ...saBaseUser,
      roles: [{ id: 'role-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
    };
    const approvedRes = await reqJson(
      server,
      'POST',
      `/api/v1/engineering/dfm-reviews/${review.id}/approve`,
      { notes: 'Approved by Super Admin' },
      csrfHeaders(),
    );
    assert.equal(approvedRes.status, 200);
    assert.equal((approvedRes.body.data as { status: string }).status, 'APPROVED');
  });

  it('enforces least-privilege DFM_ENGINEER role catalog and full HTTP separation of duties vs QUALITY_HEAD, PRODUCTION_MANAGER, and SUPER_ADMIN', async () => {
    const dfmEngineerRole = INITIAL_ROLES.find((r) => r.code === 'DFM_ENGINEER');
    assert.ok(dfmEngineerRole, 'DFM_ENGINEER role must exist in INITIAL_ROLES');
    assert.equal(dfmEngineerRole.isSystem, false);
    assert.ok(Array.isArray(dfmEngineerRole.permissionKeys));
    assert.deepEqual([...dfmEngineerRole.permissionKeys].sort(), [
      'dashboard.overview.read',
      'documents.files.read',
      'documents.files.upload',
      'engineering.dfm.create',
      'engineering.dfm.read',
      'engineering.dfm.update',
      'rfqs.records.read',
    ]);
    assert.equal(dfmEngineerRole.permissionKeys.includes('engineering.dfm.approve'), false);
    assert.equal(dfmEngineerRole.permissionKeys.includes('engineering.dfm.assign'), false);

    const qualityHeadRole = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD');
    assert.ok(qualityHeadRole && Array.isArray(qualityHeadRole.permissionKeys));
    assert.equal(qualityHeadRole.permissionKeys.includes('engineering.dfm.read'), true);
    assert.equal(qualityHeadRole.permissionKeys.includes('engineering.dfm.approve'), true);
    assert.equal(qualityHeadRole.permissionKeys.includes('engineering.dfm.create'), false);
    assert.equal(qualityHeadRole.permissionKeys.includes('engineering.dfm.update'), false);

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rollamo-phase2e-rbac-matrix-'));
    tempDirs.push(dir);
    const storage = new LocalStorageProvider({ storageRoot: dir, skipRootPolicyValidation: true });
    const harness = new InMemoryEngineeringHarness({ storage });
    const { service } = harness.createServices();

    const makeRoleUser = (
      userId: string,
      roleCode: string,
      perms: readonly string[],
    ): AuthenticatedUser => ({
      ...buildTestUser([...perms], userId),
      roles: [{ id: `role-${roleCode.toLowerCase()}`, code: roleCode, name: roleCode }],
    });

    const dfmEngineerUser = makeRoleUser(
      ENGINEER_1_ID,
      'DFM_ENGINEER',
      dfmEngineerRole.permissionKeys as readonly string[],
    );
    const qualityHeadUser = makeRoleUser(
      APPROVER_ID,
      'QUALITY_HEAD',
      qualityHeadRole.permissionKeys as readonly string[],
    );
    const prodMgrRole = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER')!;
    const prodMgrUser = makeRoleUser(
      ENGINEER_2_ID,
      'PRODUCTION_MANAGER',
      prodMgrRole.permissionKeys as readonly string[],
    );
    const dualPermNonAdminUser = makeRoleUser(ENGINEER_1_ID, 'HYBRID_CUSTOM', [
      'engineering.dfm.read',
      'engineering.dfm.update',
      'engineering.dfm.approve',
    ]);

    let currentUser: AuthenticatedUser = dfmEngineerUser;
    const rbac = createRbacMiddleware({ securityEventRepo: { record: async () => {} } });
    const csrf = createCsrfMiddleware({
      getAllowedOrigins: () => [TEST_ORIGIN],
      getCsrfCookieName: () => 'csrf_token',
      getCsrfHeaderName: () => 'x-csrf-token',
      getCsrfSecret: () => TEST_CSRF_SECRET,
      getRefreshCookieName: () => 'refresh_token',
      securityEventRepo: { record: async () => {} },
    });

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use((req, _res, next) => {
      req.user = currentUser;
      req.authSessionId = SESSION_ID;
      next();
    });
    app.use(
      '/api/v1/engineering',
      createEngineeringRoutes({
        authMiddleware: (_req, _res, next) => next(),
        csrfMiddleware: csrf,
        permissionMiddleware: rbac.requirePermission,
        allPermissionsMiddleware: rbac.requireAllPermissions,
        controller: createEngineeringController(service),
      }),
    );
    // Representative restricted commercial/admin gates to prove DFM_ENGINEER cannot access them
    app.post('/api/v1/costing/sheets', csrf, rbac.requirePermission('costing.sheets.create'), (_req, res) =>
      res.status(201).json({ ok: true }),
    );
    app.post('/api/v1/quotations', csrf, rbac.requirePermission('quotations.records.create'), (_req, res) =>
      res.status(201).json({ ok: true }),
    );
    app.get('/api/v1/settings/users', rbac.requirePermission('settings.users.read'), (_req, res) =>
      res.status(200).json({ ok: true }),
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);

    const csrfHeaders = (): Record<string, string> => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return { Origin: TEST_ORIGIN, Cookie: `csrf_token=${token}`, 'X-CSRF-Token': token };
    };

    // 1. DFM_ENGINEER executes full engineering technical flow + submit for approval
    assert.equal((await reqJson(server, 'GET', '/api/v1/engineering/dfm/queue')).status, 200);
    const startRes = await reqJson(
      server,
      'POST',
      `/api/v1/engineering/items/${ITEM_1_ID}/dfm-reviews`,
      { assignedEngineerId: ENGINEER_1_ID },
      csrfHeaders(),
    );
    assert.equal(startRes.status, 201);
    const reviewId = (startRes.body.data as { id: string }).id;

    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const mp = buildMultipartWithFields(
      {
        seriesKey: 'CUSTOMER_2D_DRAWING',
        drawingType: '2D_PDF',
        revisionCode: 'Rev-Eng-1',
        changeSummary: 'Initial DFM engineer upload',
      },
      { filename: 'eng-rev1.pdf', contentType: 'application/pdf', content: buildPdfBytes('Eng Rev 1') },
    );
    const upRes = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/upload`,
      {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
        body: new Uint8Array(mp.body),
      },
    );
    assert.equal(upRes.status, 201);
    const rev1Id = ((await upRes.json()) as { data: { id: string } }).data.id;

    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/start-review`, {}, csrfHeaders())).status,
      200,
    );
    assert.equal(
      (
        await reqJson(
          server,
          'PATCH',
          `/api/v1/engineering/dfm-reviews/${reviewId}/assessment`,
          {
            targetRevisionId: rev1Id,
            feasibilityOutcome: 'FEASIBLE',
            recommendedMaterial: 'IS 2062 E250',
            recommendedProcess: 'Progressive Stamping',
            riskLevel: 'LOW',
            engineeringSummary: 'Tooling feasible with standard strip layout.',
          },
          csrfHeaders(),
        )
      ).status,
      200,
    );
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/submit`, {}, csrfHeaders())).status,
      200,
    );

    // 2. DFM_ENGINEER is blocked (403) from approve, reject, assign, and non-engineering restricted routes
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/approve`, {}, csrfHeaders())).status,
      403,
    );
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/engineering/dfm-reviews/${reviewId}/reject`,
          { reason: 'Unauthorized self reject check' },
          csrfHeaders(),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await reqJson(
          server,
          'PATCH',
          `/api/v1/engineering/dfm-reviews/${reviewId}/assignee`,
          { assignedEngineerId: ENGINEER_2_ID },
          csrfHeaders(),
        )
      ).status,
      403,
    );
    assert.equal(
      (await reqJson(server, 'POST', '/api/v1/costing/sheets', {}, csrfHeaders())).status,
      403,
    );
    assert.equal(
      (await reqJson(server, 'POST', '/api/v1/quotations', {}, csrfHeaders())).status,
      403,
    );
    assert.equal((await reqJson(server, 'GET', '/api/v1/settings/users')).status, 403);

    // 3. Non-SUPER_ADMIN with both update & approve cannot self-approve (409)
    currentUser = dualPermNonAdminUser;
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/approve`, {}, csrfHeaders())).status,
      409,
    );

    // 4. PRODUCTION_MANAGER has read-only access (200 GET, 403 write/approve)
    currentUser = prodMgrUser;
    assert.equal((await reqJson(server, 'GET', `/api/v1/engineering/items/${ITEM_1_ID}/dfm-context`)).status, 200);
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/approve`, {}, csrfHeaders())).status,
      403,
    );

    // 5. QUALITY_HEAD cannot mutate assessments (403), CAN approve and reopen (200/201)
    currentUser = qualityHeadUser;
    assert.equal(
      (
        await reqJson(
          server,
          'PATCH',
          `/api/v1/engineering/dfm-reviews/${reviewId}/assessment`,
          { engineeringSummary: 'Attempted approver edit' },
          csrfHeaders(),
        )
      ).status,
      403,
    );
    assert.equal(
      (await reqJson(server, 'POST', `/api/v1/engineering/dfm-reviews/${reviewId}/approve`, {}, csrfHeaders())).status,
      200,
    );

    // Upload rev2 as DFM_ENGINEER, verify DFM_ENGINEER still gets 403 on reopen, while QUALITY_HEAD succeeds (201)
    currentUser = dfmEngineerUser;
    const mp2 = buildMultipartWithFields(
      {
        seriesKey: 'CUSTOMER_2D_DRAWING',
        drawingType: '2D_PDF',
        revisionCode: 'Rev-Eng-2',
        changeSummary: 'ECO tolerance change',
      },
      { filename: 'eng-rev2.pdf', contentType: 'application/pdf', content: buildPdfBytes('Eng Rev 2') },
    );
    const upRes2 = await fetch(
      `http://127.0.0.1:${addr.port}/api/v1/engineering/items/${ITEM_1_ID}/drawing-revisions/upload`,
      {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': `multipart/form-data; boundary=${mp2.boundary}` },
        body: new Uint8Array(mp2.body),
      },
    );
    assert.equal(upRes2.status, 201);
    const rev2Id = ((await upRes2.json()) as { data: { id: string } }).data.id;

    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/engineering/dfm-reviews/${reviewId}/reopen`,
          { targetRevisionId: rev2Id, reason: 'DFM engineer cannot self-reopen' },
          csrfHeaders(),
        )
      ).status,
      403,
    );
    currentUser = qualityHeadUser;
    assert.equal(
      (
        await reqJson(
          server,
          'POST',
          `/api/v1/engineering/dfm-reviews/${reviewId}/reopen`,
          { targetRevisionId: rev2Id, reason: 'Quality Head reopens after customer ECO' },
          csrfHeaders(),
        )
      ).status,
      201,
    );
  });
});
