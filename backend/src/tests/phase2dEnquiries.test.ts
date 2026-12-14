import assert from 'node:assert/strict';
import http from 'node:http';
import { after, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import { drizzle } from 'drizzle-orm/node-postgres';
import express, { type RequestHandler } from 'express';
import { createApp } from '../app.js';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import { createDocumentSequenceService } from '../modules/document-sequences/documentSequence.service.js';
import {
  createEnquiryController,
  createEnquiryRoutes,
  ENQUIRY_CUSTOMER_EDITABLE_STATUSES,
  ENQUIRY_TERMINAL_STATUSES,
  EnquiryRepository,
  EnquiryService,
  validateCloseTransition,
  validateManualStatusTransition,
  type CommercialActivityRecord,
  type CreateEnquiryActivityRepoInput,
  type CreateEnquiryRepoInput,
  type EnquiryActivityListFilters,
  type EnquiryAssigneeSummary,
  type EnquiryDetailRecord,
  type EnquiryListFilters,
  type EnquiryRecord,
  type EnquiryRepositoryContract,
  type EnquiryStatus,
  type EnquiryTerminalStatus,
  type PaginationMeta,
  type UpdateEnquiryRepoInput,
} from '../modules/enquiries/index.js';
import type { ActorContext } from '../modules/organization/organization.service.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

const ALL_ENQUIRY_STATUSES: readonly EnquiryStatus[] = [
  'NEW',
  'IN_REVIEW',
  'RFQ_CREATED',
  'DFM_PENDING',
  'COSTING_PENDING',
  'QUOTED',
  'WON',
  'LOST',
  'CLOSED',
  'CANCELLED',
];

const ACTOR_USER_ID = '00000000-0000-4000-8000-000000000101';
const ASSIGNEE_ACTIVE_ID = '00000000-0000-4000-8000-000000000102';
const ASSIGNEE_DISABLED_ID = '00000000-0000-4000-8000-000000000103';
const ASSIGNEE_LOCKED_ID = '00000000-0000-4000-8000-000000000104';
const SECOND_ACTIVE_USER_ID = '00000000-0000-4000-8000-000000000105';
const SESSION_ID = '00000000-0000-4000-8000-000000000201';
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000009999';

const CUST_ACTIVE_ID = '11111111-1111-4111-8111-111111111111';
const CUST_SECOND_ID = '11111111-1111-4111-8111-111111111112';
const CUST_INACTIVE_ID = '11111111-1111-4111-8111-111111111113';

const CONTACT_A_ACTIVE_ID = '22222222-2222-4222-8222-222222222221';
const CONTACT_A_INACTIVE_ID = '22222222-2222-4222-8222-222222222222';
const CONTACT_B_ACTIVE_ID = '22222222-2222-4222-8222-222222222223';

const TEST_ORIGIN = 'http://localhost:5173';
const TEST_CSRF_SECRET = 'phase2d2-test-csrf-secret-value-at-least-32-chars';

interface AuditEntry {
  id: string;
  actorUserId: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | null;
  previousValues?: Record<string, unknown> | null;
  updatedValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

class InMemoryEnquiryHarness {
  customers = new Map<string, { id: string; customerCode: string; name: string; isActive: boolean }>();
  contacts = new Map<
    string,
    {
      id: string;
      customerId: string;
      name: string;
      designation: string | null;
      email: string | null;
      phone: string | null;
      isPrimary: boolean;
      isActive: boolean;
    }
  >();
  users = new Map<string, EnquiryAssigneeSummary>();
  enquiries = new Map<string, EnquiryRecord>();
  linkedRfqs: Array<{ id: string; enquiryId: string; status: string }> = [];
  activities: CommercialActivityRecord[] = [];
  audits: AuditEntry[] = [];
  lockEvents: string[] = [];
  sequenceConfig: { configured: boolean; active: boolean; counter: number } = {
    configured: true,
    active: true,
    counter: 0,
  };
  failAuditNext = false;
  simulateSerializedTx = false;
  private txChain: Promise<void> = Promise.resolve();
  onBeforeEnquiryLock?: (txIndex: number) => Promise<void> | void;
  private txCounter = 0;
  private idSeq = 1;

  constructor() {
    this.customers.set(CUST_ACTIVE_ID, {
      id: CUST_ACTIVE_ID,
      customerCode: 'CUST-A',
      name: 'Apex Precision Dies',
      isActive: true,
    });
    this.customers.set(CUST_SECOND_ID, {
      id: CUST_SECOND_ID,
      customerCode: 'CUST-B',
      name: 'Bharat Auto Forge',
      isActive: true,
    });
    this.customers.set(CUST_INACTIVE_ID, {
      id: CUST_INACTIVE_ID,
      customerCode: 'CUST-INACT',
      name: 'Retired Tooling Ltd',
      isActive: false,
    });

    this.contacts.set(CONTACT_A_ACTIVE_ID, {
      id: CONTACT_A_ACTIVE_ID,
      customerId: CUST_ACTIVE_ID,
      name: 'Asha Deshmukh',
      designation: 'Procurement Lead',
      email: 'asha@apex.example',
      phone: '+91-9876543210',
      isPrimary: true,
      isActive: true,
    });
    this.contacts.set(CONTACT_A_INACTIVE_ID, {
      id: CONTACT_A_INACTIVE_ID,
      customerId: CUST_ACTIVE_ID,
      name: 'Former Buyer',
      designation: null,
      email: null,
      phone: null,
      isPrimary: false,
      isActive: false,
    });
    this.contacts.set(CONTACT_B_ACTIVE_ID, {
      id: CONTACT_B_ACTIVE_ID,
      customerId: CUST_SECOND_ID,
      name: 'Rohan Kulkarni',
      designation: 'Procurement Lead',
      email: 'rohan@bharat.example',
      phone: '+91-9876543210',
      isPrimary: true,
      isActive: true,
    });

    this.users.set(ACTOR_USER_ID, {
      id: ACTOR_USER_ID,
      email: 'sales.manager@rollamo.test',
      status: 'ACTIVE',
    });
    this.users.set(ASSIGNEE_ACTIVE_ID, {
      id: ASSIGNEE_ACTIVE_ID,
      email: 'estimator@rollamo.test',
      status: 'ACTIVE',
    });
    this.users.set(SECOND_ACTIVE_USER_ID, {
      id: SECOND_ACTIVE_USER_ID,
      email: 'lead.engineer@rollamo.test',
      status: 'ACTIVE',
    });
    this.users.set(ASSIGNEE_DISABLED_ID, {
      id: ASSIGNEE_DISABLED_ID,
      email: 'disabled@rollamo.test',
      status: 'DISABLED',
    });
    this.users.set(ASSIGNEE_LOCKED_ID, {
      id: ASSIGNEE_LOCKED_ID,
      email: 'locked@rollamo.test',
      status: 'LOCKED',
    });
  }

  private nextUuid(prefix: string): string {
    const suffix = String(this.idSeq++).padStart(12, '0');
    return `${prefix}-0000-4000-8000-${suffix}`;
  }

  private hydrate(record: EnquiryRecord): EnquiryDetailRecord {
    const customer = this.customers.get(record.customerId);
    const contact = record.contactId ? this.contacts.get(record.contactId) : undefined;
    const assignee = record.assignedToUserId
      ? this.users.get(record.assignedToUserId)
      : undefined;

    return {
      ...record,
      customer: customer
        ? {
            id: customer.id,
            customerCode: customer.customerCode,
            name: customer.name,
            isActive: customer.isActive,
          }
        : null,
      contact: contact
        ? {
            id: contact.id,
            name: contact.name,
            designation: contact.designation,
            email: contact.email,
            phone: contact.phone,
            isActive: contact.isActive,
          }
        : null,
      assignedTo: assignee
        ? {
            id: assignee.id,
            email: assignee.email,
          }
        : null,
    };
  }

  private cloneState() {
    return {
      enquiries: new Map(
        Array.from(this.enquiries.entries()).map(([k, v]) => [k, { ...v }]),
      ),
      activities: this.activities.map((item) => ({ ...item })),
      audits: this.audits.map((item) => ({ ...item })),
      sequenceCounter: this.sequenceConfig.counter,
      idSeq: this.idSeq,
    };
  }

  private restoreState(snapshot: ReturnType<InMemoryEnquiryHarness['cloneState']>) {
    this.enquiries = snapshot.enquiries;
    this.activities = snapshot.activities;
    this.audits = snapshot.audits;
    this.sequenceConfig.counter = snapshot.sequenceCounter;
    this.idSeq = snapshot.idSeq;
  }

  createService(): EnquiryService {
    const repo: EnquiryRepositoryContract = {
      list: async (filters: EnquiryListFilters) => {
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        let items = Array.from(this.enquiries.values()).map((r) => this.hydrate(r));

        if (filters.status) {
          items = items.filter((item) => item.status === filters.status);
        }
        if (filters.priority) {
          items = items.filter((item) => item.priority === filters.priority);
        }
        if (filters.source) {
          items = items.filter((item) => item.source === filters.source);
        }
        if (filters.customerId) {
          items = items.filter((item) => item.customerId === filters.customerId);
        }
        if (filters.unassignedOnly) {
          items = items.filter((item) => item.assignedToUserId === null);
        } else if (filters.assignedToUserId) {
          items = items.filter((item) => item.assignedToUserId === filters.assignedToUserId);
        }
        if (filters.receivedFrom) {
          items = items.filter((item) => item.receivedAt >= filters.receivedFrom!);
        }
        if (filters.receivedTo) {
          items = items.filter((item) => item.receivedAt <= filters.receivedTo!);
        }
        if (filters.search?.trim()) {
          const needle = filters.search.trim().toLowerCase();
          items = items.filter(
            (item) =>
              item.enquiryNumber.toLowerCase().includes(needle) ||
              item.subject.toLowerCase().includes(needle) ||
              (item.customer?.name.toLowerCase().includes(needle) ?? false) ||
              (item.customer?.customerCode.toLowerCase().includes(needle) ?? false),
          );
        }

        const dir = filters.sortOrder === 'asc' ? 1 : -1;
        const sortBy = filters.sortBy ?? 'receivedAt';
        items.sort((a, b) => {
          const valA = a[sortBy];
          const valB = b[sortBy];
          if (valA instanceof Date && valB instanceof Date) {
            return (valA.getTime() - valB.getTime()) * dir || a.id.localeCompare(b.id);
          }
          return (
            String(valA ?? '').localeCompare(String(valB ?? '')) * dir ||
            a.id.localeCompare(b.id)
          );
        });

        const total = items.length;
        const offset = (page - 1) * limit;
        const meta: PaginationMeta = {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        };
        return { items: items.slice(offset, offset + limit), meta };
      },

      findById: async (enquiryId: string) => {
        const row = this.enquiries.get(enquiryId);
        return row ? this.hydrate(row) : null;
      },

      findByIdForUpdate: async (enquiryId: string, tx: DbExecutor) => {
        const txIdx = (tx as unknown as { __txIdx?: number }).__txIdx ?? 0;
        if (this.onBeforeEnquiryLock) {
          await this.onBeforeEnquiryLock(txIdx);
        }
        this.lockEvents.push(`enquiries:for_update:${enquiryId}`);
        const row = this.enquiries.get(enquiryId);
        return row ? { ...row } : null;
      },

      findLinkedRfqStatus: async (enquiryId: string) => {
        this.lockEvents.push(`rfqs:for_share:${enquiryId}`);
        const matches = this.linkedRfqs.filter((r) => r.enquiryId === enquiryId);
        return {
          hasAny: matches.length > 0,
          hasActive: matches.some((r) => r.status !== 'CANCELLED'),
        };
      },

      findCustomerForShare: async (customerId: string) => {
        this.lockEvents.push(`customers:for_share:${customerId}`);
        const customer = this.customers.get(customerId);
        return customer ? { id: customer.id, isActive: customer.isActive } : null;
      },

      findCustomerContactForShare: async (customerId: string, contactId: string) => {
        this.lockEvents.push(`customer_contacts:for_share:${contactId}`);
        const contact = this.contacts.get(contactId);
        if (!contact || contact.customerId !== customerId) {
          return null;
        }
        return {
          id: contact.id,
          customerId: contact.customerId,
          isActive: contact.isActive,
        };
      },

      findUserByIdForShare: async (userId: string) => {
        this.lockEvents.push(`users:for_share:${userId}`);
        const user = this.users.get(userId);
        return user ? { ...user } : null;
      },

      findUserById: async (userId: string) => {
        const user = this.users.get(userId);
        return user ? { ...user } : null;
      },

      create: async (input: CreateEnquiryRepoInput) => {
        const now = new Date();
        const created: EnquiryRecord = {
          id: this.nextUuid('33333333'),
          enquiryNumber: input.enquiryNumber,
          customerId: input.customerId,
          contactId: input.contactId,
          subject: input.subject,
          description: input.description,
          source: input.source,
          priority: input.priority,
          status: input.status,
          assignedToUserId: input.assignedToUserId,
          receivedAt: input.receivedAt,
          targetQuoteDate: input.targetQuoteDate,
          closureReason: null,
          closedAt: null,
          closedByUserId: null,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
          createdAt: now,
          updatedAt: now,
        };
        this.enquiries.set(created.id, created);
        return { ...created };
      },

      update: async (enquiryId: string, input: UpdateEnquiryRepoInput) => {
        const existing = this.enquiries.get(enquiryId);
        if (!existing) {
          throw ApiError.notFound('Enquiry not found');
        }
        const updated: EnquiryRecord = {
          ...existing,
          customerId: input.customerId ?? existing.customerId,
          contactId: input.contactId !== undefined ? input.contactId : existing.contactId,
          subject: input.subject ?? existing.subject,
          description:
            input.description !== undefined ? input.description : existing.description,
          source: input.source ?? existing.source,
          priority: input.priority ?? existing.priority,
          status: input.status ?? existing.status,
          assignedToUserId:
            input.assignedToUserId !== undefined
              ? input.assignedToUserId
              : existing.assignedToUserId,
          receivedAt: input.receivedAt ?? existing.receivedAt,
          targetQuoteDate:
            input.targetQuoteDate !== undefined
              ? input.targetQuoteDate
              : existing.targetQuoteDate,
          closureReason:
            input.closureReason !== undefined ? input.closureReason : existing.closureReason,
          closedAt: input.closedAt !== undefined ? input.closedAt : existing.closedAt,
          closedByUserId:
            input.closedByUserId !== undefined
              ? input.closedByUserId
              : existing.closedByUserId,
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        this.enquiries.set(enquiryId, updated);
        return { ...updated };
      },

      listActivities: async (enquiryId: string, filters: EnquiryActivityListFilters) => {
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        let items = this.activities.filter((item) => item.enquiryId === enquiryId);
        if (filters.activityType) {
          items = items.filter((item) => item.activityType === filters.activityType);
        }
        const dir = filters.sortOrder === 'asc' ? 1 : -1;
        items.sort(
          (a, b) =>
            (a.occurredAt.getTime() - b.occurredAt.getTime()) * dir ||
            a.id.localeCompare(b.id),
        );
        const total = items.length;
        const offset = (page - 1) * limit;
        return {
          items: items.slice(offset, offset + limit),
          meta: {
            page,
            limit,
            total,
            totalPages: total === 0 ? 0 : Math.ceil(total / limit),
          },
        };
      },

      createActivity: async (input: CreateEnquiryActivityRepoInput) => {
        const actor = this.users.get(input.createdByUserId);
        const created: CommercialActivityRecord = {
          id: this.nextUuid('44444444'),
          enquiryId: input.enquiryId,
          rfqId: null,
          activityType: input.activityType,
          summary: input.summary,
          details: input.details ?? null,
          occurredAt: input.occurredAt ?? new Date(),
          createdByUserId: input.createdByUserId,
          createdByEmail: actor?.email ?? null,
          createdAt: new Date(),
        };
        this.activities.push(created);
        return { ...created };
      },
    };

    return new EnquiryService({
      enquiryRepo: repo,
      sequenceService: {
        allocateNextNumber: async (documentType: string) => {
          assert.equal(documentType, 'ENQUIRY');
          this.lockEvents.push(`document_sequences:for_update:${documentType}`);
          if (!this.sequenceConfig.configured) {
            throw ApiError.notFound(`Document sequence "${documentType}" is not configured`);
          }
          if (!this.sequenceConfig.active) {
            throw ApiError.badRequest(`Document sequence "${documentType}" is inactive`);
          }
          this.sequenceConfig.counter += 1;
          return {
            documentNumber: `ENQ-2026-${String(this.sequenceConfig.counter).padStart(6, '0')}`,
            sequenceNumber: this.sequenceConfig.counter,
            period: '2026',
          };
        },
      },
      auditService: {
        record: async (input) => {
          if (this.failAuditNext) {
            this.failAuditNext = false;
            throw new Error('Simulated audit log persistence failure');
          }
          const entry: AuditEntry = {
            id: this.nextUuid('55555555'),
            actorUserId: input.actorUserId ?? null,
            action: input.action,
            module: input.module,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? {},
          };
          this.audits.push(entry);
          return {
            id: entry.id,
            actorUserId: entry.actorUserId,
            actorEmail: 'sales.manager@rollamo.test',
            action: entry.action,
            module: entry.module,
            entityType: entry.entityType,
            entityId: entry.entityId,
            previousValues: entry.previousValues ?? null,
            updatedValues: entry.updatedValues ?? null,
            metadata: entry.metadata ?? {},
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
            createdAt: new Date(),
          };
        },
      },
      runTx: async (fn) => {
        const execute = async () => {
          const txIdx = ++this.txCounter;
          const snapshot = this.cloneState();
          try {
            return await fn({ __txIdx: txIdx } as unknown as DatabaseTransaction);
          } catch (error) {
            this.restoreState(snapshot);
            throw error;
          }
        };

        if (!this.simulateSerializedTx) {
          return execute();
        }

        const prior = this.txChain;
        let release!: () => void;
        this.txChain = new Promise<void>((resolve) => {
          release = resolve;
        });
        await prior;
        try {
          return await execute();
        } finally {
          release();
        }
      },
    });
  }
}

async function jsonRequest(
  server: http.Server,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Server address unavailable');
  }

  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: address.port,
        path: reqPath,
        method,
        headers: {
          ...(payload
            ? {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(payload)),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            body: text ? JSON.parse(text) : null,
          });
        });
      },
    );
    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

function makeActor(permissions: string[]): AuthenticatedUser {
  return {
    id: ACTOR_USER_ID,
    email: 'sales.manager@rollamo.test',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [
      {
        id: '00000000-0000-4000-8000-000000000301',
        code: 'SALES_DIRECTOR',
        name: 'Sales Director',
      },
    ],
    permissions,
  };
}

function createMountedEnquiryTestServer(options: {
  service: EnquiryService;
  getPermissions: () => string[];
  useRealCsrf?: boolean;
}) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  const securityEventRepo = {
    record: async () => undefined,
  };

  const injectAuth: RequestHandler = (req, _res, next) => {
    req.user = makeActor(options.getPermissions());
    req.authSessionId = SESSION_ID;
    next();
  };

  const realCsrf = createCsrfMiddleware({
    getAllowedOrigins: () => [TEST_ORIGIN],
    getCsrfCookieName: () => 'csrf_token',
    getCsrfHeaderName: () => 'x-csrf-token',
    getCsrfSecret: () => TEST_CSRF_SECRET,
    getRefreshCookieName: () => 'refresh_token',
    securityEventRepo,
  });

  const noopCsrf: RequestHandler = (_req, _res, next) => next();
  const rbac = createRbacMiddleware({ securityEventRepo });

  const router = createEnquiryRoutes({
    authMiddleware: injectAuth,
    csrfMiddleware: options.useRealCsrf === false ? noopCsrf : realCsrf,
    permissionMiddleware: rbac.requirePermission,
    controller: createEnquiryController(options.service),
  });

  app.use('/api/v1/enquiries', router);
  app.use(errorMiddleware);

  const server = http.createServer(app);
  return {
    server,
    validCsrfHeaders: () => {
      const token = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return {
        origin: TEST_ORIGIN,
        cookie: `csrf_token=${token}`,
        'x-csrf-token': token,
      };
    },
    start: () =>
      new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function createSqlCaptureDrizzle(options: {
  rows?: unknown[];
  errorToThrow?: unknown;
}) {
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

const actorCtx: ActorContext = {
  userId: ACTOR_USER_ID,
  ipAddress: '127.0.0.1',
  userAgent: 'phase2d-test',
};

describe('Phase 2D.2 / 2D.2.2 — Enquiry Backend', () => {
  const serversToClose: Array<() => Promise<void>> = [];

  after(async () => {
    while (serversToClose.length > 0) {
      const closeFn = serversToClose.pop()!;
      await closeFn();
    }
  });

  it('rejects unauthenticated requests across all 8 Enquiry endpoints on real createApp()', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    serversToClose.push(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections?.();
          server.close(() => resolve());
        }),
    );

    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/enquiries' },
      { method: 'GET', path: `/api/v1/enquiries/${UNKNOWN_UUID}` },
      {
        method: 'POST',
        path: '/api/v1/enquiries',
        body: { customerId: CUST_ACTIVE_ID, subject: 'Unauthenticated create' },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${UNKNOWN_UUID}`,
        body: { subject: 'Unauthenticated update' },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${UNKNOWN_UUID}/assignee`,
        body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${UNKNOWN_UUID}/status`,
        body: { status: 'IN_REVIEW' },
      },
      {
        method: 'POST',
        path: `/api/v1/enquiries/${UNKNOWN_UUID}/close`,
        body: { status: 'CLOSED' },
      },
      { method: 'GET', path: `/api/v1/enquiries/${UNKNOWN_UUID}/activities` },
    ];

    for (const ep of endpoints) {
      const res = await jsonRequest(server, ep.method, ep.path, ep.body);
      assert.equal(res.status, 401, `Expected 401 on ${ep.method} ${ep.path}`);
    }
  });

  it('enforces real requireCsrf middleware across all 5 mutating Enquiry endpoints', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();
    const mounted = createMountedEnquiryTestServer({
      service,
      getPermissions: () => [
        'enquiries.records.read',
        'enquiries.records.create',
        'enquiries.records.update',
        'enquiries.records.assign',
        'enquiries.records.close',
      ],
      useRealCsrf: true,
    });
    await mounted.start();
    serversToClose.push(mounted.stop);

    const created = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        subject: 'CSRF multi-route verification enquiry',
        source: 'DIRECT',
        priority: 'MEDIUM',
      },
      actorCtx,
    );

    const mutations: Array<{ method: string; path: string; body: unknown }> = [
      {
        method: 'POST',
        path: '/api/v1/enquiries',
        body: { customerId: CUST_ACTIVE_ID, subject: 'CSRF valid create' },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${created.id}`,
        body: { priority: 'HIGH' },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${created.id}/assignee`,
        body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
      },
      {
        method: 'PATCH',
        path: `/api/v1/enquiries/${created.id}/status`,
        body: { status: 'IN_REVIEW' },
      },
      {
        method: 'POST',
        path: `/api/v1/enquiries/${created.id}/close`,
        body: { status: 'CLOSED', closureReason: 'Done' },
      },
    ];

    for (const mut of mutations) {
      // 1. Missing CSRF cookie & header (even with trusted Origin)
      const missingRes = await jsonRequest(mounted.server, mut.method, mut.path, mut.body, {
        origin: TEST_ORIGIN,
      });
      assert.equal(
        missingRes.status,
        403,
        `Expected 403 missing CSRF on ${mut.method} ${mut.path}`,
      );

      // 2. Invalid HMAC CSRF signature
      const badToken = issueCsrfToken('00000000-0000-4000-8000-999999999999', TEST_CSRF_SECRET);
      const invalidRes = await jsonRequest(mounted.server, mut.method, mut.path, mut.body, {
        origin: TEST_ORIGIN,
        cookie: `csrf_token=${badToken}`,
        'x-csrf-token': badToken,
      });
      assert.equal(
        invalidRes.status,
        403,
        `Expected 403 invalid CSRF signature on ${mut.method} ${mut.path}`,
      );

      // 3. Untrusted origin
      const validHeaders = mounted.validCsrfHeaders();
      const untrustedRes = await jsonRequest(mounted.server, mut.method, mut.path, mut.body, {
        ...validHeaders,
        origin: 'https://evil.example',
      });
      assert.equal(
        untrustedRes.status,
        403,
        `Expected 403 untrusted origin on ${mut.method} ${mut.path}`,
      );

      // 4. Valid session-bound HMAC CSRF succeeds
      const okRes = await jsonRequest(
        mounted.server,
        mut.method,
        mut.path,
        mut.body,
        mounted.validCsrfHeaders(),
      );
      assert.ok(
        okRes.status === 200 || okRes.status === 201,
        `Expected 200/201 with valid CSRF on ${mut.method} ${mut.path}, got ${okRes.status}`,
      );
    }
  });

  it('enforces granular RBAC denial across all 5 distinct permission groups', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();
    let grantedPermissions: string[] = [];

    const mounted = createMountedEnquiryTestServer({
      service,
      getPermissions: () => grantedPermissions,
      useRealCsrf: true,
    });
    await mounted.start();
    serversToClose.push(mounted.stop);

    const seeded = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        subject: 'RBAC target enquiry',
        source: 'DIRECT',
        priority: 'LOW',
      },
      actorCtx,
    );

    const matrix: Array<{
      granted: string[];
      allowed: Array<{ method: string; path: string; body?: unknown }>;
      denied: Array<{ method: string; path: string; body?: unknown }>;
    }> = [
      {
        granted: ['enquiries.records.read'],
        allowed: [
          { method: 'GET', path: '/api/v1/enquiries' },
          { method: 'GET', path: `/api/v1/enquiries/${seeded.id}` },
          { method: 'GET', path: `/api/v1/enquiries/${seeded.id}/activities` },
        ],
        denied: [
          {
            method: 'POST',
            path: '/api/v1/enquiries',
            body: { customerId: CUST_ACTIVE_ID, subject: 'Denied create' },
          },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}`,
            body: { subject: 'Denied update' },
          },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/assignee`,
            body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
          },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/status`,
            body: { status: 'IN_REVIEW' },
          },
          {
            method: 'POST',
            path: `/api/v1/enquiries/${seeded.id}/close`,
            body: { status: 'CLOSED' },
          },
        ],
      },
      {
        granted: ['enquiries.records.create'],
        allowed: [
          {
            method: 'POST',
            path: '/api/v1/enquiries',
            body: { customerId: CUST_ACTIVE_ID, subject: 'Creator allowed enquiry' },
          },
        ],
        denied: [
          { method: 'GET', path: '/api/v1/enquiries' },
          { method: 'PATCH', path: `/api/v1/enquiries/${seeded.id}`, body: { priority: 'HIGH' } },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/assignee`,
            body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
          },
          { method: 'POST', path: `/api/v1/enquiries/${seeded.id}/close`, body: { status: 'CLOSED' } },
        ],
      },
      {
        granted: ['enquiries.records.update'],
        allowed: [
          { method: 'PATCH', path: `/api/v1/enquiries/${seeded.id}`, body: { priority: 'HIGH' } },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/status`,
            body: { status: 'IN_REVIEW' },
          },
        ],
        denied: [
          { method: 'GET', path: '/api/v1/enquiries' },
          {
            method: 'POST',
            path: '/api/v1/enquiries',
            body: { customerId: CUST_ACTIVE_ID, subject: 'Denied create' },
          },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/assignee`,
            body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
          },
          { method: 'POST', path: `/api/v1/enquiries/${seeded.id}/close`, body: { status: 'CLOSED' } },
        ],
      },
      {
        granted: ['enquiries.records.assign'],
        allowed: [
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/assignee`,
            body: { assignedToUserId: ASSIGNEE_ACTIVE_ID },
          },
        ],
        denied: [
          { method: 'GET', path: '/api/v1/enquiries' },
          { method: 'PATCH', path: `/api/v1/enquiries/${seeded.id}`, body: { priority: 'LOW' } },
          { method: 'POST', path: `/api/v1/enquiries/${seeded.id}/close`, body: { status: 'CLOSED' } },
        ],
      },
      {
        granted: ['enquiries.records.close'],
        allowed: [
          { method: 'POST', path: `/api/v1/enquiries/${seeded.id}/close`, body: { status: 'CLOSED' } },
        ],
        denied: [
          { method: 'GET', path: `/api/v1/enquiries/${seeded.id}/activities` },
          {
            method: 'POST',
            path: '/api/v1/enquiries',
            body: { customerId: CUST_ACTIVE_ID, subject: 'Denied create' },
          },
          { method: 'PATCH', path: `/api/v1/enquiries/${seeded.id}`, body: { priority: 'LOW' } },
          {
            method: 'PATCH',
            path: `/api/v1/enquiries/${seeded.id}/assignee`,
            body: { assignedToUserId: null },
          },
        ],
      },
    ];

    for (const group of matrix) {
      grantedPermissions = group.granted;
      for (const req of group.denied) {
        const res = await jsonRequest(
          mounted.server,
          req.method,
          req.path,
          req.body,
          mounted.validCsrfHeaders(),
        );
        assert.equal(
          res.status,
          403,
          `Expected 403 with [${group.granted.join(',')}] on ${req.method} ${req.path}`,
        );
      }
      for (const req of group.allowed) {
        const res = await jsonRequest(
          mounted.server,
          req.method,
          req.path,
          req.body,
          mounted.validCsrfHeaders(),
        );
        assert.ok(
          res.status === 200 || res.status === 201,
          `Expected 200/201 with [${group.granted.join(',')}] on ${req.method} ${req.path}, got ${res.status}`,
        );
      }
    }
  });

  it('validates every allowed and rejected status and close transition exhaustively', () => {
    for (const fromStatus of ALL_ENQUIRY_STATUSES) {
      for (const toStatus of ALL_ENQUIRY_STATUSES) {
        if (fromStatus === 'NEW' && toStatus === 'IN_REVIEW') {
          assert.doesNotThrow(() => validateManualStatusTransition(fromStatus, toStatus));
        } else {
          assert.throws(
            () => validateManualStatusTransition(fromStatus, toStatus),
            ApiError,
            `Expected manual transition ${fromStatus} -> ${toStatus} to be rejected`,
          );
        }
      }

      for (const terminalTarget of ENQUIRY_TERMINAL_STATUSES) {
        const shouldAllow =
          !ENQUIRY_TERMINAL_STATUSES.includes(fromStatus as EnquiryTerminalStatus) &&
          !(fromStatus === 'NEW' && terminalTarget === 'WON');

        if (shouldAllow) {
          const reason =
            terminalTarget === 'LOST' || terminalTarget === 'CANCELLED'
              ? 'Customer cancelled requirement'
              : null;
          assert.equal(
            validateCloseTransition(fromStatus, terminalTarget, reason),
            reason,
            `Expected close transition ${fromStatus} -> ${terminalTarget} to be allowed`,
          );
          if (terminalTarget === 'LOST' || terminalTarget === 'CANCELLED') {
            assert.throws(
              () => validateCloseTransition(fromStatus, terminalTarget, '   '),
              (err: unknown) => err instanceof ApiError && err.statusCode === 400,
            );
          }
        } else {
          assert.throws(
            () => validateCloseTransition(fromStatus, terminalTarget, 'Reason'),
            (err: unknown) => err instanceof ApiError && err.statusCode === 409,
            `Expected close transition ${fromStatus} -> ${terminalTarget} to be rejected`,
          );
        }
      }
    }
  });

  it('M-1: enforces customer reassignment rules across lifecycle progression, linked RFQs, and concurrent locking', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();

    // 1. Customer change while NEW is allowed with valid new customer + contact
    const newEnq = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        contactId: CONTACT_A_ACTIVE_ID,
        subject: 'Reassignable NEW enquiry',
        source: 'DIRECT',
        priority: 'MEDIUM',
      },
      actorCtx,
    );
    const updatedWhileNew = await service.updateEnquiry(
      newEnq.id,
      { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
      actorCtx,
    );
    assert.equal(updatedWhileNew.customerId, CUST_SECOND_ID);
    assert.equal(updatedWhileNew.contactId, CONTACT_B_ACTIVE_ID);

    // 2. Customer change while IN_REVIEW is allowed
    await service.transitionEnquiryStatus(newEnq.id, { status: 'IN_REVIEW' }, actorCtx);
    const updatedWhileReview = await service.updateEnquiry(
      newEnq.id,
      { customerId: CUST_ACTIVE_ID, contactId: CONTACT_A_ACTIVE_ID },
      actorCtx,
    );
    assert.equal(updatedWhileReview.customerId, CUST_ACTIVE_ID);
    assert.equal(updatedWhileReview.contactId, CONTACT_A_ACTIVE_ID);

    // 3. Even if status is IN_REVIEW, linked active OR historical RFQ blocks customer reassignment
    harness.linkedRfqs.push({ id: '99999999-9999-4999-8999-999999999991', enquiryId: newEnq.id, status: 'DRAFT' });
    await assert.rejects(
      () =>
        service.updateEnquiry(
          newEnq.id,
          { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    harness.linkedRfqs[0]!.status = 'CANCELLED';
    await assert.rejects(
      () =>
        service.updateEnquiry(
          newEnq.id,
          { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    harness.linkedRfqs.length = 0;

    // 4. Customer change after progression (RFQ_CREATED, DFM_PENDING, COSTING_PENDING, QUOTED) is rejected (409)
    for (const progressedStatus of [
      'RFQ_CREATED',
      'DFM_PENDING',
      'COSTING_PENDING',
      'QUOTED',
    ] as const) {
      assert.equal((ENQUIRY_CUSTOMER_EDITABLE_STATUSES as readonly string[]).includes(progressedStatus), false);
      const raw = harness.enquiries.get(newEnq.id)!;
      raw.status = progressedStatus;

      await assert.rejects(
        () =>
          service.updateEnquiry(
            newEnq.id,
            { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
            actorCtx,
          ),
        (err: unknown) => err instanceof ApiError && err.statusCode === 409,
      );

      // Same customerId supplied after progression causes no ownership change and succeeds
      const sameCustRes = await service.updateEnquiry(
        newEnq.id,
        { customerId: CUST_ACTIVE_ID, subject: `Edited in ${progressedStatus}` },
        actorCtx,
      );
      assert.equal(sameCustRes.customerId, CUST_ACTIVE_ID);
      assert.equal(sameCustRes.subject, `Edited in ${progressedStatus}`);

      // Priority/description update after progression continues to work
      const editFieldsRes = await service.updateEnquiry(
        newEnq.id,
        { priority: 'HIGH', description: `Notes during ${progressedStatus}` },
        actorCtx,
      );
      assert.equal(editFieldsRes.priority, 'HIGH');
      assert.equal(editFieldsRes.description, `Notes during ${progressedStatus}`);
    }

    // 5. Concurrent lifecycle progression (close -> WON) and customer reassignment serialize cleanly under row lock
    const raceEnq = await service.createEnquiry(
      { customerId: CUST_ACTIVE_ID, subject: 'Concurrent progression race', source: 'DIRECT', priority: 'MEDIUM' },
      actorCtx,
    );
    await service.transitionEnquiryStatus(raceEnq.id, { status: 'IN_REVIEW' }, actorCtx);
    harness.simulateSerializedTx = true;
    const [closeOutcome, updateOutcome] = await Promise.allSettled([
      service.closeEnquiry(raceEnq.id, { status: 'WON', closureReason: 'PO won' }, actorCtx),
      service.updateEnquiry(
        raceEnq.id,
        { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
        actorCtx,
      ),
    ]);
    assert.equal(closeOutcome.status, 'fulfilled');
    assert.equal(updateOutcome.status, 'rejected');
    assert.ok(updateOutcome.reason instanceof ApiError && updateOutcome.reason.statusCode === 409);
    assert.equal(harness.enquiries.get(raceEnq.id)?.status, 'WON');
    assert.equal(harness.enquiries.get(raceEnq.id)?.customerId, CUST_ACTIVE_ID);
    harness.simulateSerializedTx = false;
  });

  it('M-2 & L-1: ensures GET document-sequences has no write-on-read and parent FOR SHARE locking follows canonical order', async () => {
    let upsertCalls = 0;
    const seqStore = new Map<string, any>();
    const seqService = createDocumentSequenceService({
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
      auditService: { record: async () => ({} as never) },
      sequenceRepo: {
        list: async () => Array.from(seqStore.values()),
        findByType: async (t) => seqStore.get(t) ?? null,
        findByTypeForUpdate: async (t) => seqStore.get(t) ?? null,
        upsert: async (input) => {
          upsertCalls += 1;
          const rec = {
            id: `seq-${input.documentType}`,
            documentType: input.documentType,
            prefix: input.prefix,
            padding: input.padding,
            resetCycle: input.resetCycle,
            currentPeriod: input.currentPeriod,
            nextNumber: input.nextNumber ?? 1,
            isActive: input.isActive ?? true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          seqStore.set(input.documentType, rec);
          return rec;
        },
        advanceSequence: async () => {
          throw new Error('unused');
        },
      },
    });

    // GET list must be read-only (zero writes)
    const listedBefore = await seqService.listSequences();
    assert.deepEqual(listedBefore, []);
    assert.equal(upsertCalls, 0);

    // Explicit PUT configuration initializes ENQUIRY cleanly
    const initialized = await seqService.upsertSequence(
      {
        documentType: 'ENQUIRY',
        prefix: 'ENQ',
        padding: 6,
        resetCycle: 'CALENDAR_YEAR',
        currentPeriod: '2026',
        nextNumber: 1,
        isActive: true,
      },
      actorCtx,
    );
    assert.equal(initialized.documentType, 'ENQUIRY');
    assert.equal(upsertCalls, 1);

    // L-1 canonical lock ordering check during createEnquiry and updateEnquiry
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();
    harness.lockEvents.length = 0;

    const created = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        contactId: CONTACT_A_ACTIVE_ID,
        subject: 'Lock ordering verification',
        source: 'DIRECT',
        priority: 'MEDIUM',
        assignedToUserId: ASSIGNEE_ACTIVE_ID,
      },
      actorCtx,
    );

    assert.deepEqual(harness.lockEvents, [
      `customers:for_share:${CUST_ACTIVE_ID}`,
      `customer_contacts:for_share:${CONTACT_A_ACTIVE_ID}`,
      `users:for_share:${ASSIGNEE_ACTIVE_ID}`,
      'document_sequences:for_update:ENQUIRY',
    ]);

    harness.lockEvents.length = 0;
    await service.updateEnquiry(
      created.id,
      { customerId: CUST_SECOND_ID, contactId: CONTACT_B_ACTIVE_ID },
      actorCtx,
    );

    assert.deepEqual(harness.lockEvents, [
      `enquiries:for_update:${created.id}`,
      `rfqs:for_share:${created.id}`,
      `customers:for_share:${CUST_SECOND_ID}`,
      `customer_contacts:for_share:${CONTACT_B_ACTIVE_ID}`,
    ]);
  });

  it('creates enquiry using ENQUIRY sequence, records activity and audit atomically, and rolls back on failure', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();

    const created = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        contactId: CONTACT_A_ACTIVE_ID,
        subject: ' Progressive die set for stator lamination ',
        description: 'Requires 4-cavity carbide die',
        source: 'EMAIL',
        priority: 'HIGH',
        assignedToUserId: ASSIGNEE_ACTIVE_ID,
      },
      actorCtx,
    );

    assert.equal(created.enquiryNumber, 'ENQ-2026-000001');
    assert.equal(created.status, 'NEW');
    assert.equal(created.subject, 'Progressive die set for stator lamination');
    assert.equal(created.customer?.name, 'Apex Precision Dies');
    assert.equal(created.contact?.id, CONTACT_A_ACTIVE_ID);
    assert.equal(created.assignedTo?.id, ASSIGNEE_ACTIVE_ID);
    assert.equal('passwordHash' in (created.assignedTo ?? {}), false);
    assert.equal(created.closedAt, null);
    assert.equal(created.closedByUserId, null);

    // Audit failure rolls back enquiry, activity, and allocated sequence number
    harness.failAuditNext = true;
    await assert.rejects(
      () =>
        service.createEnquiry(
          {
            customerId: CUST_ACTIVE_ID,
            subject: 'Should roll back on audit error',
            source: 'DIRECT',
            priority: 'MEDIUM',
          },
          actorCtx,
        ),
      /audit log persistence failure/,
    );
    assert.equal(harness.enquiries.size, 1);
    assert.equal(harness.activities.length, 1);
    assert.equal(harness.sequenceConfig.counter, 1);

    const second = await service.createEnquiry(
      {
        customerId: CUST_SECOND_ID,
        contactId: CONTACT_B_ACTIVE_ID,
        subject: 'Hot forging die assembly',
        source: 'PHONE',
        priority: 'URGENT',
      },
      actorCtx,
    );
    assert.equal(second.enquiryNumber, 'ENQ-2026-000002');
  });

  it('rejects missing or inactive ENQUIRY sequence without auto-seeding', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();

    harness.sequenceConfig.configured = false;
    await assert.rejects(
      () =>
        service.createEnquiry(
          {
            customerId: CUST_ACTIVE_ID,
            subject: 'Missing sequence test',
            source: 'DIRECT',
            priority: 'MEDIUM',
          },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    harness.sequenceConfig.configured = true;
    harness.sequenceConfig.active = false;
    await assert.rejects(
      () =>
        service.createEnquiry(
          {
            customerId: CUST_ACTIVE_ID,
            subject: 'Inactive sequence test',
            source: 'DIRECT',
            priority: 'MEDIUM',
          },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });

  it('enforces customer, contact, and assignee validation on create and direct assign/unassign', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();

    // Create rejects missing/inactive customer, wrong-customer/inactive contact, and non-ACTIVE assignees
    await assert.rejects(
      () =>
        service.createEnquiry(
          { customerId: UNKNOWN_UUID, subject: 'Unknown cust', source: 'DIRECT', priority: 'LOW' },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
    await assert.rejects(
      () =>
        service.createEnquiry(
          { customerId: CUST_INACTIVE_ID, subject: 'Inactive cust', source: 'DIRECT', priority: 'LOW' },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    await assert.rejects(
      () =>
        service.createEnquiry(
          {
            customerId: CUST_ACTIVE_ID,
            contactId: CONTACT_B_ACTIVE_ID,
            subject: 'Cross customer contact',
            source: 'DIRECT',
            priority: 'LOW',
          },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    await assert.rejects(
      () =>
        service.createEnquiry(
          {
            customerId: CUST_ACTIVE_ID,
            contactId: CONTACT_A_INACTIVE_ID,
            subject: 'Inactive contact',
            source: 'DIRECT',
            priority: 'LOW',
          },
          actorCtx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Direct assignEnquiry validation for active, DISABLED, LOCKED, unknown, and open unassignment (null)
    const created = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        subject: 'Assignee lifecycle validation',
        source: 'DIRECT',
        priority: 'MEDIUM',
        assignedToUserId: ASSIGNEE_ACTIVE_ID,
      },
      actorCtx,
    );
    assert.equal(created.assignedToUserId, ASSIGNEE_ACTIVE_ID);

    // Re-assigning same user is idempotent
    const countBeforeRepeat = harness.activities.length;
    const repeated = await service.assignEnquiry(
      created.id,
      { assignedToUserId: ASSIGNEE_ACTIVE_ID },
      actorCtx,
    );
    assert.equal(repeated.assignedToUserId, ASSIGNEE_ACTIVE_ID);
    assert.equal(harness.activities.length, countBeforeRepeat);

    // Direct assign rejects unknown (404), DISABLED (409), LOCKED (409)
    for (const [userId, expectedStatus] of [
      [UNKNOWN_UUID, 404],
      [ASSIGNEE_DISABLED_ID, 409],
      [ASSIGNEE_LOCKED_ID, 409],
    ] as const) {
      await assert.rejects(
        () => service.assignEnquiry(created.id, { assignedToUserId: userId }, actorCtx),
        (err: unknown) => err instanceof ApiError && err.statusCode === expectedStatus,
      );
    }

    // Reassign to second active user succeeds
    const reassigned = await service.assignEnquiry(
      created.id,
      { assignedToUserId: SECOND_ACTIVE_USER_ID },
      actorCtx,
    );
    assert.equal(reassigned.assignedToUserId, SECOND_ACTIVE_USER_ID);
    assert.equal(reassigned.assignedTo?.email, 'lead.engineer@rollamo.test');

    // Open enquiry unassignment with null succeeds and records activity & audit
    const unassigned = await service.assignEnquiry(
      created.id,
      { assignedToUserId: null },
      actorCtx,
    );
    assert.equal(unassigned.assignedToUserId, null);
    assert.equal(unassigned.assignedTo, null);
    assert.equal(harness.activities.at(-1)?.summary, 'Enquiry unassigned');
  });

  it('M-3 & L-3: covers list pagination, sorting, all filters, conflicting unassignedOnly/assignedToUserId, and isolated activity pagination', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();
    const mounted = createMountedEnquiryTestServer({
      service,
      getPermissions: () => [
        'enquiries.records.read',
        'enquiries.records.create',
        'enquiries.records.update',
        'enquiries.records.assign',
        'enquiries.records.close',
      ],
      useRealCsrf: true,
    });
    await mounted.start();
    serversToClose.push(mounted.stop);

    // Create 4 distinct enquiries across dates, sources, priorities, assignees, and customers
    const e1 = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        subject: 'Alpha stamping fixture',
        source: 'EMAIL',
        priority: 'LOW',
        assignedToUserId: ASSIGNEE_ACTIVE_ID,
        receivedAt: new Date('2026-04-01T10:00:00.000Z'),
        // Also confirms targetQuoteDate < receivedAt is accepted cleanly (no DB constraint)
        targetQuoteDate: new Date('2026-03-31T10:00:00.000Z'),
      },
      actorCtx,
    );
    const e2 = await service.createEnquiry(
      {
        customerId: CUST_SECOND_ID,
        subject: 'Bravo CNC manifold',
        source: 'WEBSITE',
        priority: 'HIGH',
        assignedToUserId: null,
        receivedAt: new Date('2026-04-05T10:00:00.000Z'),
        targetQuoteDate: new Date('2026-04-15T10:00:00.000Z'),
      },
      actorCtx,
    );
    const e3 = await service.createEnquiry(
      {
        customerId: CUST_ACTIVE_ID,
        subject: 'Charlie 100%_tolerance gauge',
        source: 'REFERRAL',
        priority: 'URGENT',
        assignedToUserId: SECOND_ACTIVE_USER_ID,
        receivedAt: new Date('2026-04-10T10:00:00.000Z'),
      },
      actorCtx,
    );
    const e4 = await service.createEnquiry(
      {
        customerId: CUST_SECOND_ID,
        subject: 'Delta progressive tool',
        source: 'EMAIL',
        priority: 'MEDIUM',
        assignedToUserId: null,
        receivedAt: new Date('2026-04-15T10:00:00.000Z'),
      },
      actorCtx,
    );

    await service.transitionEnquiryStatus(e2.id, { status: 'IN_REVIEW' }, actorCtx);
    await service.updateEnquiry(e1.id, { priority: 'MEDIUM' }, actorCtx);
    await service.assignEnquiry(e1.id, { assignedToUserId: SECOND_ACTIVE_USER_ID }, actorCtx);

    // Multi-page pagination & sorting (enquiryNumber asc, page 1 & page 2 with limit=2)
    const page1 = await jsonRequest(
      mounted.server,
      'GET',
      '/api/v1/enquiries?page=1&limit=2&sortBy=enquiryNumber&sortOrder=asc',
    );
    assert.equal(page1.status, 200);
    assert.deepEqual(page1.body.meta, { page: 1, limit: 2, total: 4, totalPages: 2 });
    assert.deepEqual(
      page1.body.data.map((r: EnquiryDetailRecord) => r.id),
      [e1.id, e2.id],
    );

    const page2 = await jsonRequest(
      mounted.server,
      'GET',
      '/api/v1/enquiries?page=2&limit=2&sortBy=enquiryNumber&sortOrder=asc',
    );
    assert.equal(page2.status, 200);
    assert.deepEqual(page2.body.meta, { page: 2, limit: 2, total: 4, totalPages: 2 });
    assert.deepEqual(
      page2.body.data.map((r: EnquiryDetailRecord) => r.id),
      [e3.id, e4.id],
    );

    // Filter by source, customerId, assignedToUserId, unassignedOnly, received date range, and search
    const bySource = await jsonRequest(mounted.server, 'GET', '/api/v1/enquiries?source=WEBSITE');
    assert.deepEqual(bySource.body.data.map((r: EnquiryDetailRecord) => r.id), [e2.id]);

    const byCustomer = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries?customerId=${CUST_SECOND_ID}&sortBy=receivedAt&sortOrder=asc`,
    );
    assert.deepEqual(byCustomer.body.data.map((r: EnquiryDetailRecord) => r.id), [e2.id, e4.id]);

    const byAssignee = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries?assignedToUserId=${SECOND_ACTIVE_USER_ID}&sortBy=receivedAt&sortOrder=desc`,
    );
    assert.deepEqual(byAssignee.body.data.map((r: EnquiryDetailRecord) => r.id), [e3.id, e1.id]);

    const unassigned = await jsonRequest(
      mounted.server,
      'GET',
      '/api/v1/enquiries?unassignedOnly=true&sortBy=receivedAt&sortOrder=asc',
    );
    assert.deepEqual(unassigned.body.data.map((r: EnquiryDetailRecord) => r.id), [e2.id, e4.id]);

    const dateRange = await jsonRequest(
      mounted.server,
      'GET',
      '/api/v1/enquiries?receivedFrom=2026-04-04T00:00:00.000Z&receivedTo=2026-04-12T00:00:00.000Z&sortBy=receivedAt&sortOrder=asc',
    );
    assert.deepEqual(dateRange.body.data.map((r: EnquiryDetailRecord) => r.id), [e2.id, e3.id]);

    const searchCode = await jsonRequest(mounted.server, 'GET', '/api/v1/enquiries?search=ENQ-2026-000003');
    assert.deepEqual(searchCode.body.data.map((r: EnquiryDetailRecord) => r.id), [e3.id]);

    // L-3 contradictory unassignedOnly=true + assignedToUserId rejected with 400
    const conflictFilter = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries?unassignedOnly=true&assignedToUserId=${SECOND_ACTIVE_USER_ID}`,
    );
    assert.equal(conflictFilter.status, 400);

    // Activity scoping & multi-page pagination between independent enquiries (e1 has 3 activities, e2 has 2)
    // Spread occurredAt timestamps to verify ascending vs descending ordering deterministically
    const e1Acts = harness.activities.filter((a) => a.enquiryId === e1.id);
    e1Acts[0]!.occurredAt = new Date('2026-04-01T10:00:00.000Z');
    e1Acts[1]!.occurredAt = new Date('2026-04-01T11:00:00.000Z');
    e1Acts[2]!.occurredAt = new Date('2026-04-01T12:00:00.000Z');

    const e1Page1Asc = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries/${e1.id}/activities?page=1&limit=2&sortOrder=asc`,
    );
    assert.equal(e1Page1Asc.status, 200);
    assert.deepEqual(e1Page1Asc.body.meta, { page: 1, limit: 2, total: 3, totalPages: 2 });
    assert.equal(e1Page1Asc.body.data.length, 2);
    assert.ok(e1Page1Asc.body.data.every((a: CommercialActivityRecord) => a.enquiryId === e1.id));

    const e1Page2Asc = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries/${e1.id}/activities?page=2&limit=2&sortOrder=asc`,
    );
    assert.equal(e1Page2Asc.status, 200);
    assert.equal(e1Page2Asc.body.data.length, 1);
    assert.equal(e1Page2Asc.body.data[0].id, e1Acts[2]!.id);

    const e1Desc = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries/${e1.id}/activities?sortOrder=desc`,
    );
    assert.equal(e1Desc.body.data[0].id, e1Acts[2]!.id);

    const e1OnlyStatus = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries/${e1.id}/activities?activityType=STATUS_CHANGE`,
    );
    assert.equal(e1OnlyStatus.body.meta.total, 1);
    assert.equal(e1OnlyStatus.body.data[0].enquiryId, e1.id);

    const e2ActsRes = await jsonRequest(
      mounted.server,
      'GET',
      `/api/v1/enquiries/${e2.id}/activities`,
    );
    assert.equal(e2ActsRes.body.meta.total, 2);
    assert.ok(e2ActsRes.body.data.every((a: CommercialActivityRecord) => a.enquiryId === e2.id));
  });

  it('M-3: verifies PATCH rules, non-existent targets, rollback on audit error, and closure consistency', async () => {
    const harness = new InMemoryEnquiryHarness();
    const service = harness.createService();
    const mounted = createMountedEnquiryTestServer({
      service,
      getPermissions: () => [
        'enquiries.records.read',
        'enquiries.records.create',
        'enquiries.records.update',
        'enquiries.records.assign',
        'enquiries.records.close',
      ],
      useRealCsrf: true,
    });
    await mounted.start();
    serversToClose.push(mounted.stop);

    const createdRes = await jsonRequest(
      mounted.server,
      'POST',
      '/api/v1/enquiries',
      {
        customerId: CUST_ACTIVE_ID,
        contactId: CONTACT_A_ACTIVE_ID,
        subject: 'Precision stamping tool',
        description: 'Initial specs',
      },
      mounted.validCsrfHeaders(),
    );
    assert.equal(createdRes.status, 201);
    const enquiryId = createdRes.body.data.id as string;

    // PATCH validation negative cases
    assert.equal(
      (await jsonRequest(mounted.server, 'PATCH', `/api/v1/enquiries/${enquiryId}`, {}, mounted.validCsrfHeaders())).status,
      400,
    );
    for (const forbidden of [
      'enquiryNumber',
      'status',
      'assignedToUserId',
      'closureReason',
      'closedAt',
      'closedByUserId',
    ] as const) {
      assert.equal(
        (
          await jsonRequest(
            mounted.server,
            'PATCH',
            `/api/v1/enquiries/${enquiryId}`,
            { [forbidden]: null },
            mounted.validCsrfHeaders(),
          )
        ).status,
        400,
      );
    }
    for (const nonNullable of ['customerId', 'subject', 'source', 'priority', 'receivedAt'] as const) {
      assert.equal(
        (
          await jsonRequest(
            mounted.server,
            'PATCH',
            `/api/v1/enquiries/${enquiryId}`,
            { [nonNullable]: null },
            mounted.validCsrfHeaders(),
          )
        ).status,
        400,
      );
    }

    // Omitted preserved + nullable cleared
    const patched = await jsonRequest(
      mounted.server,
      'PATCH',
      `/api/v1/enquiries/${enquiryId}`,
      { priority: 'URGENT', description: null },
      mounted.validCsrfHeaders(),
    );
    assert.equal(patched.status, 200);
    assert.equal(patched.body.data.priority, 'URGENT');
    assert.equal(patched.body.data.description, null);
    assert.equal(patched.body.data.subject, 'Precision stamping tool');
    assert.equal(patched.body.data.contactId, CONTACT_A_ACTIVE_ID);

    // Unknown UUID returns 404 across endpoints, malformed returns 400
    assert.equal((await jsonRequest(mounted.server, 'GET', '/api/v1/enquiries/bad-uuid')).status, 400);
    assert.equal((await jsonRequest(mounted.server, 'GET', `/api/v1/enquiries/${UNKNOWN_UUID}`)).status, 404);
    assert.equal(
      (await jsonRequest(mounted.server, 'GET', `/api/v1/enquiries/${UNKNOWN_UUID}/activities`)).status,
      404,
    );

    // Audit failure rolls back update, assign, status change, and close
    const auditLen = harness.audits.length;
    const actLen = harness.activities.length;

    harness.failAuditNext = true;
    await assert.rejects(() => service.updateEnquiry(enquiryId, { subject: 'Rollback' }, actorCtx));
    harness.failAuditNext = true;
    await assert.rejects(() => service.assignEnquiry(enquiryId, { assignedToUserId: ASSIGNEE_ACTIVE_ID }, actorCtx));
    harness.failAuditNext = true;
    await assert.rejects(() => service.transitionEnquiryStatus(enquiryId, { status: 'IN_REVIEW' }, actorCtx));
    harness.failAuditNext = true;
    await assert.rejects(() => service.closeEnquiry(enquiryId, { status: 'CANCELLED', closureReason: 'Abort' }, actorCtx));

    assert.equal(harness.audits.length, auditLen);
    assert.equal(harness.activities.length, actLen);
    assert.equal(harness.enquiries.get(enquiryId)?.status, 'NEW');
    assert.equal(harness.enquiries.get(enquiryId)?.closedAt, null);

    // Close + repeat close + terminal immutability
    await service.transitionEnquiryStatus(enquiryId, { status: 'IN_REVIEW' }, actorCtx);
    const closedWon = await service.closeEnquiry(enquiryId, { status: 'WON' }, actorCtx);
    assert.equal(closedWon.status, 'WON');
    assert.ok(closedWon.closedAt instanceof Date);
    assert.equal(closedWon.closedByUserId, ACTOR_USER_ID);

    const repeatClose = await jsonRequest(
      mounted.server,
      'POST',
      `/api/v1/enquiries/${enquiryId}/close`,
      { status: 'LOST', closureReason: 'Repeat' },
      mounted.validCsrfHeaders(),
    );
    assert.equal(repeatClose.status, 409);

    const terminalPatch = await jsonRequest(
      mounted.server,
      'PATCH',
      `/api/v1/enquiries/${enquiryId}`,
      { subject: 'Edit after close' },
      mounted.validCsrfHeaders(),
    );
    assert.equal(terminalPatch.status, 409);
  });

  it('M-3 Repository: verifies Drizzle SQL generation (ILIKE escaping, filters, activity scoping, FOR UPDATE / FOR SHARE) and PG error translation', async () => {
    // 1. list() SQL filter composition + ILIKE escaping
    const { db: listDb, queries: listQueries } = createSqlCaptureDrizzle({
      rows: [{ total: 0 }],
    });
    const repo = new EnquiryRepository();
    await repo.list(
      {
        page: 2,
        limit: 10,
        search: '100%_die\\set',
        status: 'IN_REVIEW',
        priority: 'HIGH',
        source: 'EMAIL',
        customerId: CUST_ACTIVE_ID,
        assignedToUserId: ASSIGNEE_ACTIVE_ID,
        receivedFrom: new Date('2026-04-01T00:00:00.000Z'),
        receivedTo: new Date('2026-04-30T23:59:59.999Z'),
        sortBy: 'enquiryNumber',
        sortOrder: 'asc',
      },
      listDb,
    );

    assert.equal(listQueries.length, 2);
    assert.match(listQueries[0]!.text, /from "enquiries".*left join "customers"/i);
    assert.ok(listQueries[0]!.values.includes('%100\\%\\_die\\\\set%'));
    assert.match(listQueries[1]!.text, /order by "enquiries"\."enquiry_number" asc/i);
    assert.ok(listQueries[1]!.values.includes(10)); // limit & offset

    // 2. listActivities() SQL scoping strictly by enquiry_id + activity_type + order
    const { db: actDb, queries: actQueries } = createSqlCaptureDrizzle({
      rows: [{ total: 0 }],
    });
    await repo.listActivities(
      UNKNOWN_UUID,
      { page: 1, limit: 5, activityType: 'NOTE', sortOrder: 'asc' },
      actDb,
    );
    assert.equal(actQueries.length, 2);
    assert.match(actQueries[0]!.text, /"commercial_activities"\."enquiry_id" = \$1/i);
    assert.equal(actQueries[0]!.values[0], UNKNOWN_UUID);
    assert.match(actQueries[1]!.text, /order by "commercial_activities"\."occurred_at" asc/i);

    // 3. FOR UPDATE & FOR SHARE SQL emission
    const { db: lockDb, queries: lockQueries } = createSqlCaptureDrizzle({ rows: [] });
    await repo.findByIdForUpdate(UNKNOWN_UUID, lockDb);
    await repo.findLinkedRfqStatus(UNKNOWN_UUID, lockDb);
    await repo.findCustomerForShare(CUST_ACTIVE_ID, lockDb);
    await repo.findCustomerContactForShare(CUST_ACTIVE_ID, CONTACT_A_ACTIVE_ID, lockDb);
    await repo.findUserByIdForShare(ASSIGNEE_ACTIVE_ID, lockDb);

    assert.match(lockQueries[0]!.text, /from "enquiries".*for update/i);
    assert.match(lockQueries[1]!.text, /from "rfqs".*for share/i);
    assert.match(lockQueries[2]!.text, /from "customers".*for share/i);
    assert.match(lockQueries[3]!.text, /from "customer_contacts".*for share/i);
    assert.match(lockQueries[4]!.text, /from "users".*for share/i);

    // 4. PostgreSQL error code translation (direct & wrapped .cause)
    const errCases: Array<{
      pgError: Record<string, unknown>;
      expectedStatus: number;
      expectedPattern: RegExp;
    }> = [
      {
        pgError: { code: '23505', constraint: 'enquiries_enquiry_number_uq' },
        expectedStatus: 409,
        expectedPattern: /Generated enquiry number already exists/,
      },
      {
        pgError: { cause: { code: '23503', constraint: 'enquiries_contact_customer_fk' } },
        expectedStatus: 400,
        expectedPattern: /Selected contact does not belong/,
      },
      {
        pgError: { code: '23514', constraint: 'enquiries_closure_consistency_chk' },
        expectedStatus: 409,
        expectedPattern: /closure state violates consistency/i,
      },
      {
        pgError: { cause: { code: '23514', constraint: 'commercial_activities_target_chk' } },
        expectedStatus: 400,
        expectedPattern: /Commercial activity target constraint failed/,
      },
    ];

    for (const tc of errCases) {
      const { db: errDb } = createSqlCaptureDrizzle({ errorToThrow: tc.pgError });
      await assert.rejects(
        () =>
          repo.create(
            {
              enquiryNumber: 'ENQ-2026-000001',
              customerId: CUST_ACTIVE_ID,
              contactId: null,
              subject: 'PG error test',
              description: null,
              source: 'DIRECT',
              priority: 'MEDIUM',
              status: 'NEW',
              assignedToUserId: null,
              receivedAt: new Date(),
              targetQuoteDate: null,
              createdBy: ACTOR_USER_ID,
              updatedBy: ACTOR_USER_ID,
            },
            errDb,
          ),
        (err: unknown) =>
          err instanceof ApiError &&
          err.statusCode === tc.expectedStatus &&
          tc.expectedPattern.test(err.message),
      );
    }
  });
});
