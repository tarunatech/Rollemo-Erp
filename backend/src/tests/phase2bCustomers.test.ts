import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createApp } from '../app.js';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import { resolveEffectivePermissions } from '../database/rbac.utils.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import {
  createCustomerController,
  createCustomerRepository,
  createCustomerRoutes,
  createCustomerService,
  type CreateCustomerContactInput,
  type CreateCustomerInput,
  type CustomerContactListFilters,
  type CustomerContactRecord,
  type CustomerListFilters,
  type CustomerRecord,
  type CustomerRepositoryContract,
  type UpdateCustomerContactInput,
  type UpdateCustomerInput,
} from '../modules/customers/index.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const USER_ID = '00000000-0000-4000-8000-000000000101';
const SESSION_ID = '00000000-0000-4000-8000-000000000201';

/**
 * In-memory test double for CustomerRepositoryContract that mirrors PostgreSQL
 * uniqueness constraints (case-insensitive customer_code and single active primary
 * contact per customer) so service/route behavior is verified without live DB writes.
 */
function createInMemoryCustomerRepo(): {
  repo: CustomerRepositoryContract;
  customers: CustomerRecord[];
  contacts: CustomerContactRecord[];
} {
  const customers: CustomerRecord[] = [];
  const contacts: CustomerContactRecord[] = [];

  const repo: CustomerRepositoryContract = {
    async list(filters: CustomerListFilters) {
      let filtered = [...customers];
      if (filters.customerType !== undefined) {
        filtered = filtered.filter((c) => c.customerType === filters.customerType);
      }
      if (filters.isActive !== undefined) {
        filtered = filtered.filter((c) => c.isActive === filters.isActive);
      }
      if (filters.search) {
        const needle = filters.search.toLowerCase();
        filtered = filtered.filter((c) =>
          [
            c.customerCode,
            c.name,
            c.legalName,
            c.gstin,
            c.pan,
            c.taxRegistrationNumber,
            c.billingCity,
            c.billingState,
          ].some((v) => (v ?? '').toLowerCase().includes(needle)),
        );
      }

      const sortField = filters.sortBy ?? 'createdAt';
      const dir = filters.sortOrder === 'asc' ? 1 : -1;
      filtered.sort((a, b) => {
        const valA = a[sortField];
        const valB = b[sortField];
        if (valA instanceof Date && valB instanceof Date) {
          return (valA.getTime() - valB.getTime()) * dir;
        }
        return String(valA).localeCompare(String(valB)) * dir;
      });

      const total = filtered.length;
      const offset = (filters.page - 1) * filters.limit;
      const items = filtered.slice(offset, offset + filters.limit);

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findById(customerId: string) {
      return customers.find((c) => c.id === customerId) ?? null;
    },

    async findByIdForUpdate(customerId: string) {
      return customers.find((c) => c.id === customerId) ?? null;
    },

    async findByCode(customerCode: string) {
      const lower = customerCode.trim().toLowerCase();
      return customers.find((c) => c.customerCode.toLowerCase() === lower) ?? null;
    },

    async create(input: CreateCustomerInput, actorUserId: string) {
      if (customers.some((c) => c.customerCode.toLowerCase() === input.customerCode.toLowerCase())) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), {
          code: '23505',
          constraint: 'customers_code_lower_uq',
        });
      }
      const now = new Date();
      const record: CustomerRecord = {
        id: crypto.randomUUID(),
        customerCode: input.customerCode,
        name: input.name,
        legalName: input.legalName ?? null,
        customerType: input.customerType ?? 'PROSPECT',
        gstin: input.gstin ?? null,
        taxRegistrationNumber: input.taxRegistrationNumber ?? null,
        pan: input.pan ?? null,
        billingAddress: input.billingAddress ?? null,
        billingCity: input.billingCity ?? null,
        billingState: input.billingState ?? null,
        billingCountry: input.billingCountry ?? 'India',
        billingPostalCode: input.billingPostalCode ?? null,
        shippingAddress: input.shippingAddress ?? null,
        shippingCity: input.shippingCity ?? null,
        shippingState: input.shippingState ?? null,
        shippingCountry: input.shippingCountry ?? null,
        shippingPostalCode: input.shippingPostalCode ?? null,
        currency: input.currency ?? 'INR',
        paymentTerms: input.paymentTerms ?? null,
        creditDays: input.creditDays ?? null,
        isActive: input.isActive ?? true,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      customers.push(record);
      return { ...record };
    },

    async update(customerId: string, input: UpdateCustomerInput, actorUserId: string) {
      const idx = customers.findIndex((c) => c.id === customerId);
      if (idx === -1) return null;
      const existing = customers[idx];
      const next: CustomerRecord = {
        ...existing,
        ...(input.customerCode !== undefined ? { customerCode: input.customerCode } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
        ...(input.customerType !== undefined ? { customerType: input.customerType } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
        ...(input.taxRegistrationNumber !== undefined
          ? { taxRegistrationNumber: input.taxRegistrationNumber }
          : {}),
        ...(input.pan !== undefined ? { pan: input.pan } : {}),
        ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
        ...(input.billingCity !== undefined ? { billingCity: input.billingCity } : {}),
        ...(input.billingState !== undefined ? { billingState: input.billingState } : {}),
        ...(input.billingCountry !== undefined ? { billingCountry: input.billingCountry } : {}),
        ...(input.billingPostalCode !== undefined
          ? { billingPostalCode: input.billingPostalCode }
          : {}),
        ...(input.shippingAddress !== undefined ? { shippingAddress: input.shippingAddress } : {}),
        ...(input.shippingCity !== undefined ? { shippingCity: input.shippingCity } : {}),
        ...(input.shippingState !== undefined ? { shippingState: input.shippingState } : {}),
        ...(input.shippingCountry !== undefined ? { shippingCountry: input.shippingCountry } : {}),
        ...(input.shippingPostalCode !== undefined
          ? { shippingPostalCode: input.shippingPostalCode }
          : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.paymentTerms !== undefined ? { paymentTerms: input.paymentTerms } : {}),
        ...(input.creditDays !== undefined ? { creditDays: input.creditDays } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: actorUserId,
        updatedAt: new Date(),
      };
      customers[idx] = next;
      return { ...next };
    },

    async listContactsByCustomer(customerId: string, filters: CustomerContactListFilters = {}) {
      let rows = contacts.filter((c) => c.customerId === customerId);
      if (filters.isActive !== undefined) {
        rows = rows.filter((c) => c.isActive === filters.isActive);
      }
      if (filters.search) {
        const needle = filters.search.toLowerCase();
        rows = rows.filter((c) =>
          [c.name, c.designation, c.email, c.phone].some((v) =>
            (v ?? '').toLowerCase().includes(needle),
          ),
        );
      }
      rows.sort((a, b) => {
        if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return rows.map((r) => ({ ...r }));
    },

    async findContactByIdAndCustomer(customerId: string, contactId: string) {
      const row = contacts.find((c) => c.id === contactId && c.customerId === customerId);
      return row ? { ...row } : null;
    },

    async findPrimaryActiveContact(customerId: string) {
      const row = contacts.find(
        (c) => c.customerId === customerId && c.isPrimary && c.isActive,
      );
      return row ? { ...row } : null;
    },

    async clearActivePrimaryContacts(
      customerId: string,
      excludeContactId: string | null,
      actorUserId: string,
    ) {
      const changed: CustomerContactRecord[] = [];
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        if (
          c.customerId === customerId &&
          c.isPrimary &&
          c.isActive &&
          (!excludeContactId || c.id !== excludeContactId)
        ) {
          const updated: CustomerContactRecord = {
            ...c,
            isPrimary: false,
            updatedBy: actorUserId,
            updatedAt: new Date(),
          };
          contacts[i] = updated;
          changed.push({ ...updated });
        }
      }
      return changed;
    },

    async createContact(
      customerId: string,
      input: CreateCustomerContactInput,
      actorUserId: string,
    ) {
      const isPrimary = input.isPrimary ?? false;
      const isActive = input.isActive ?? true;
      if (
        isPrimary &&
        isActive &&
        contacts.some((c) => c.customerId === customerId && c.isPrimary && c.isActive)
      ) {
        const { ApiError } = await import('../utils/ApiError.js');
        throw ApiError.conflict(
          'Customer already has an active primary contact; retry primary assignment',
        );
      }
      const now = new Date();
      const record: CustomerContactRecord = {
        id: crypto.randomUUID(),
        customerId,
        name: input.name,
        designation: input.designation ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        isPrimary,
        isActive,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      contacts.push(record);
      return { ...record };
    },

    async updateContact(
      customerId: string,
      contactId: string,
      input: UpdateCustomerContactInput,
      actorUserId: string,
    ) {
      const idx = contacts.findIndex((c) => c.id === contactId && c.customerId === customerId);
      if (idx === -1) return null;
      const existing = contacts[idx];
      const nextPrimary = input.isPrimary ?? existing.isPrimary;
      const nextActive = input.isActive ?? existing.isActive;
      if (
        nextPrimary &&
        nextActive &&
        contacts.some(
          (c) =>
            c.customerId === customerId &&
            c.id !== contactId &&
            c.isPrimary &&
            c.isActive,
        )
      ) {
        throw Object.assign(new Error('duplicate active primary contact'), {
          code: '23505',
          constraint: 'customer_contacts_primary_active_uq',
        });
      }
      const next: CustomerContactRecord = {
        ...existing,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: actorUserId,
        updatedAt: new Date(),
      };
      contacts[idx] = next;
      return { ...next };
    },
  };

  return { repo, customers, contacts };
}

function createHarness() {
  const store = createInMemoryCustomerRepo();
  const auditRecords: Array<Record<string, unknown>> = [];
  const securityEvents: Array<Record<string, unknown>> = [];
  const mockTx = {} as DatabaseTransaction;

  const service = createCustomerService({
    customerRepo: store.repo,
    auditService: {
      async record(entry) {
        auditRecords.push(entry as unknown as Record<string, unknown>);
        return entry as never;
      },
    },
    runInTransaction: async (fn) => fn(mockTx),
  });

  const rbac = createRbacMiddleware({
    securityEventRepo: {
      async record(entry) {
        securityEvents.push(entry as unknown as Record<string, unknown>);
        return entry as never;
      },
    },
  });

  function buildApp(userProvider: () => AuthenticatedUser | undefined) {
    const app = express();
    app.use(express.json());
    const routes = createCustomerRoutes({
      controller: createCustomerController(service),
      requireAuthMiddleware: (req, _res, next) => {
        const user = userProvider();
        if (user) {
          req.user = user;
          req.authSessionId = SESSION_ID;
        }
        next();
      },
      requireCsrfMiddleware: (_req, _res, next) => next(),
      requirePermissionMiddleware: rbac.requirePermission,
    });
    app.use('/api/v1/customers', routes);
    app.use(errorMiddleware);
    return app;
  }

  return { store, auditRecords, securityEvents, service, buildApp };
}

async function httpJson(
  app: express.Express,
  method: string,
  urlPath: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, any> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  try {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: payload ? { 'Content-Type': 'application/json' } : {},
      body: payload,
    });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as Record<string, any>) : {},
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 2B Customer Master & Contact API (mocked repository & DB constraint translation)', () => {
  it('creates, retrieves, updates partial fields without overwriting, searches, filters, and paginates customers', async () => {
    const { buildApp, auditRecords } = createHarness();
    const salesUser: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'role-sd', code: 'SALES_DIRECTOR', name: 'Sales Director' }],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => salesUser);

    // 1. Create customer (PROSPECT with GSTIN normalized uppercase)
    const createRes = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: ' cust-alpha-01 ',
      name: 'Alpha Precision Dies',
      legalName: 'Alpha Precision Dies Pvt. Ltd.',
      customerType: 'PROSPECT',
      gstin: '24aabca1234f1z5',
      pan: 'aabca1234f',
      billingCity: 'Vadodara',
      billingState: 'Gujarat',
      creditDays: 30,
      paymentTerms: '30 Days Net',
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.success, true);
    assert.equal(createRes.body.data.customerCode, 'CUST-ALPHA-01');
    assert.equal(createRes.body.data.gstin, '24AABCA1234F1Z5');
    assert.equal(createRes.body.data.pan, 'AABCA1234F');
    assert.equal(createRes.body.data.currency, 'INR');
    const alphaId = createRes.body.data.id as string;

    // 2. Create second customer (ACTIVE_CUSTOMER) for search & filter checks
    const createRes2 = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'CUST-BETA-02',
      name: 'Beta Automotive Components',
      customerType: 'ACTIVE_CUSTOMER',
      billingCity: 'Pune',
      billingState: 'Maharashtra',
      isActive: false,
    });
    assert.equal(createRes2.status, 201);

    // 3. Partial PATCH update preserves untouched fields (gstin, pan, billingCity, creditDays remain intact)
    const patchRes = await httpJson(app, 'PATCH', `/api/v1/customers/${alphaId}`, {
      customerType: 'ACTIVE_CUSTOMER',
      shippingCity: 'Ahmedabad',
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.customerType, 'ACTIVE_CUSTOMER');
    assert.equal(patchRes.body.data.shippingCity, 'Ahmedabad');
    assert.equal(patchRes.body.data.gstin, '24AABCA1234F1Z5');
    assert.equal(patchRes.body.data.billingCity, 'Vadodara');
    assert.equal(patchRes.body.data.creditDays, 30);

    // 4. Get detail includes contacts array
    const detailRes = await httpJson(app, 'GET', `/api/v1/customers/${alphaId}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.id, alphaId);
    assert.deepEqual(detailRes.body.data.contacts, []);

    // 5. Search by GSTIN & paginate/filter by customerType + isActive
    const gstSearch = await httpJson(
      app,
      'GET',
      '/api/v1/customers?search=24AABCA1234F1Z5&page=1&limit=10',
    );
    assert.equal(gstSearch.status, 200);
    assert.equal(gstSearch.body.data.length, 1);
    assert.equal(gstSearch.body.data[0].id, alphaId);

    const activeFilter = await httpJson(
      app,
      'GET',
      '/api/v1/customers?customerType=ACTIVE_CUSTOMER&isActive=false&page=1&limit=1',
    );
    assert.equal(activeFilter.status, 200);
    assert.equal(activeFilter.body.data.length, 1);
    assert.equal(activeFilter.body.data[0].customerCode, 'CUST-BETA-02');
    assert.equal(activeFilter.body.meta.total, 1);
    assert.equal(activeFilter.body.meta.totalPages, 1);

    // 6. Verify audit log entries recorded for CUSTOMER_CREATED & CUSTOMER_UPDATED
    const customerAuditActions = auditRecords.map((a) => a.action);
    assert.ok(customerAuditActions.includes('CUSTOMER_CREATED'));
    assert.ok(customerAuditActions.includes('CUSTOMER_UPDATED'));
    const updateAudit = auditRecords.find(
      (a) => a.action === 'CUSTOMER_UPDATED' && a.entityId === alphaId,
    );
    assert.ok(updateAudit);
    assert.equal((updateAudit.previousValues as any).customerType, 'PROSPECT');
    assert.equal((updateAudit.updatedValues as any).customerType, 'ACTIVE_CUSTOMER');
  });

  it('rejects duplicate customer codes case-insensitively and translates PostgreSQL 23505 conflicts cleanly', async () => {
    const { buildApp } = createHarness();
    const user: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => user);

    const r1 = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'ROL-100',
      name: 'First Customer',
    });
    assert.equal(r1.status, 201);

    const r2 = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'ROL-200',
      name: 'Second Customer',
    });
    assert.equal(r2.status, 201);

    // Duplicate case-insensitive create -> 409
    const dupCreate = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'rol-100',
      name: 'Duplicate Customer',
    });
    assert.equal(dupCreate.status, 409);
    assert.equal(dupCreate.body.error.code, 'CONFLICT');

    // Duplicate case-insensitive update onto another customer's code -> 409
    const dupUpdate = await httpJson(app, 'PATCH', `/api/v1/customers/${r2.body.data.id}`, {
      customerCode: 'rol-100',
    });
    assert.equal(dupUpdate.status, 409);

    // Verify repository translates raw PostgreSQL 23505 unique errors on insert race
    const failingExecutor = {
      insert() {
        return {
          values() {
            return {
              async returning() {
                throw Object.assign(new Error('duplicate key'), {
                  code: '23505',
                  constraint: 'customers_code_lower_uq',
                });
              },
            };
          },
        };
      },
    } as unknown as DbExecutor;

    const realRepo = createCustomerRepository(() => failingExecutor);
    await assert.rejects(
      () =>
        realRepo.create(
          { customerCode: 'ROL-100', name: 'Race Customer' },
          USER_ID,
          failingExecutor,
        ),
      (err: any) => err.statusCode === 409 && err.code === 'CONFLICT',
    );
  });

  it('rejects malformed input, empty update payloads, invalid GSTIN/email, and missing customers', async () => {
    const { buildApp } = createHarness();
    const user: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => user);

    // Bad GSTIN & negative creditDays
    const badCreate = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'BAD-01',
      name: 'Bad GSTIN Co',
      gstin: 'NOT-A-GSTIN',
      creditDays: -5,
    });
    assert.equal(badCreate.status, 400);

    // Missing customer GET & PATCH
    const missingId = '00000000-0000-4000-8000-000000009999';
    const missingGet = await httpJson(app, 'GET', `/api/v1/customers/${missingId}`);
    assert.equal(missingGet.status, 404);

    // Empty PATCH body -> 400
    const created = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'VAL-01',
      name: 'Valid Co',
    });
    assert.equal(created.status, 201);
    const emptyPatch = await httpJson(app, 'PATCH', `/api/v1/customers/${created.body.data.id}`, {});
    assert.equal(emptyPatch.status, 400);

    // Invalid contact email & phone
    const badContact = await httpJson(
      app,
      'POST',
      `/api/v1/customers/${created.body.data.id}/contacts`,
      {
        name: 'John Doe',
        email: 'not-an-email',
        phone: 'abc',
      },
    );
    assert.equal(badContact.status, 400);

    // Adding contact to nonexistent customer -> 404
    const missingCustContact = await httpJson(app, 'POST', `/api/v1/customers/${missingId}/contacts`, {
      name: 'Orphan Contact',
    });
    assert.equal(missingCustContact.status, 404);
  });

  it('enforces customer-scoped contact isolation, primary switching, deactivation, and conflict handling', async () => {
    const { buildApp, auditRecords, store } = createHarness();
    const user: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => user);

    const custA = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'CUST-A',
      name: 'Customer A',
    });
    const custB = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'CUST-B',
      name: 'Customer B',
    });
    const custAId = custA.body.data.id as string;
    const custBId = custB.body.data.id as string;

    // Create primary contact 1 for Customer A
    const c1 = await httpJson(app, 'POST', `/api/v1/customers/${custAId}/contacts`, {
      name: 'Alice Buyer',
      designation: 'Procurement Lead',
      email: 'Alice@CustA.com',
      phone: '+91 9825011111',
      isPrimary: true,
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.email, 'alice@custa.com');
    assert.equal(c1.body.data.isPrimary, true);
    const contact1Id = c1.body.data.id as string;

    // Create secondary contact 2 for Customer A
    const c2 = await httpJson(app, 'POST', `/api/v1/customers/${custAId}/contacts`, {
      name: 'Bob Engineer',
      email: 'bob@custa.com',
      isPrimary: false,
    });
    assert.equal(c2.status, 201);
    const contact2Id = c2.body.data.id as string;

    // Create contact for Customer B
    const cB = await httpJson(app, 'POST', `/api/v1/customers/${custBId}/contacts`, {
      name: 'Eve Other',
      isPrimary: true,
    });
    assert.equal(cB.status, 201);
    const contactBId = cB.body.data.id as string;

    // Cross-customer contact read, update, primary switch, deactivate MUST reject with 404
    const crossGet = await httpJson(app, 'GET', `/api/v1/customers/${custAId}/contacts/${contactBId}`);
    assert.equal(crossGet.status, 404);

    const crossPatch = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${custAId}/contacts/${contactBId}`,
      { name: 'Hijacked Name' },
    );
    assert.equal(crossPatch.status, 404);

    const crossPrimary = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${custAId}/contacts/${contactBId}/primary`,
    );
    assert.equal(crossPrimary.status, 404);

    // Confirm Customer B's contact was untouched
    const verifyB = await httpJson(app, 'GET', `/api/v1/customers/${custBId}/contacts/${contactBId}`);
    assert.equal(verifyB.status, 200);
    assert.equal(verifyB.body.data.name, 'Eve Other');

    // Switch primary contact for Customer A -> demotes contact1, promotes contact2 atomically
    const switchRes = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${custAId}/contacts/${contact2Id}/primary`,
    );
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.body.data.isPrimary, true);

    const listA = await httpJson(app, 'GET', `/api/v1/customers/${custAId}/contacts`);
    assert.equal(listA.status, 200);
    const updated1 = listA.body.data.find((c: any) => c.id === contact1Id);
    const updated2 = listA.body.data.find((c: any) => c.id === contact2Id);
    assert.equal(updated1.isPrimary, false);
    assert.equal(updated2.isPrimary, true);

    // Deactivate current primary contact 2 -> isActive=false AND isPrimary=false
    const deactRes = await httpJson(
      app,
      'POST',
      `/api/v1/customers/${custAId}/contacts/${contact2Id}/deactivate`,
    );
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.body.data.isActive, false);
    assert.equal(deactRes.body.data.isPrimary, false);

    // Trying to set inactive contact as primary -> 400
    const promoteInactive = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${custAId}/contacts/${contact2Id}/primary`,
    );
    assert.equal(promoteInactive.status, 400);

    // Simulate concurrent primary-contact conflict (PostgreSQL partial unique 23505)
    await store.repo.updateContact(
      custAId,
      contact1Id,
      { isPrimary: true },
      USER_ID,
      {} as DbExecutor,
    );
    const conflictingRepo: CustomerRepositoryContract = {
      ...store.repo,
      async clearActivePrimaryContacts() {
        // Simulate another concurrent transaction racing after clear and winning the partial unique index
        return [];
      },
    };
    const conflictService = createCustomerService({
      customerRepo: conflictingRepo,
      auditService: {
        async record(entry) {
          auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });
    await assert.rejects(
      () =>
        conflictService.createCustomerContact(
          custAId,
          { name: 'Racer Primary', isPrimary: true },
          { userId: USER_ID },
        ),
      (err: any) => err.statusCode === 409 && err.code === 'CONFLICT',
    );

    // Verify real Drizzle repository also translates raw PostgreSQL 23505 on customer_contacts_primary_active_uq
    const failingContactExecutor = {
      insert() {
        return {
          values() {
            return {
              async returning() {
                throw Object.assign(new Error('duplicate primary contact'), {
                  code: '23505',
                  constraint: 'customer_contacts_primary_active_uq',
                });
              },
            };
          },
        };
      },
    } as unknown as DbExecutor;
    const realRepo = createCustomerRepository(() => failingContactExecutor);
    await assert.rejects(
      () =>
        realRepo.createContact(
          custAId,
          { name: 'Race Primary Contact', isPrimary: true },
          USER_ID,
          failingContactExecutor,
        ),
      (err: any) => err.statusCode === 409 && err.code === 'CONFLICT',
    );

    // Audit trail verification
    const actions = auditRecords.map((a) => a.action);
    assert.ok(actions.includes('CUSTOMER_CONTACT_CREATED'));
    assert.ok(actions.includes('CUSTOMER_PRIMARY_CONTACT_CHANGED'));
    assert.ok(actions.includes('CUSTOMER_CONTACT_DEACTIVATED'));
  });

  it('enforces RBAC permissions without hardcoded role names, verifies multi-role union, and protects mounted routes', async () => {
    const { buildApp, securityEvents } = createHarness();
    let currentUser: AuthenticatedUser | undefined;
    const app = buildApp(() => currentUser);

    // 1. Mounted real createApp() requires authentication on /api/v1/customers
    const realApp = createApp();
    const unauthReal = await httpJson(realApp, 'GET', '/api/v1/customers');
    assert.equal(unauthReal.status, 401);

    // 2. Role-name check: fake SALES_DIRECTOR with ZERO granted permissions is DENIED (403)
    currentUser = {
      id: USER_ID,
      email: 'fake-director@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-fake', code: 'SALES_DIRECTOR', name: 'Sales Director' }],
      permissions: [],
    };
    const deniedList = await httpJson(app, 'GET', '/api/v1/customers');
    assert.equal(deniedList.status, 403);
    assert.ok(securityEvents.some((e) => e.eventType === 'ACCESS_DENIED'));

    // 3. Read-only user (custom role code, read permission only): GET passes, POST/PATCH return 403
    currentUser = {
      id: USER_ID,
      email: 'reader@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-custom-ro', code: 'CUSTOM_ANALYST', name: 'Custom Analyst' }],
      permissions: ['crm.customers.read'],
    };
    const allowedList = await httpJson(app, 'GET', '/api/v1/customers');
    assert.equal(allowedList.status, 200);

    const deniedCreate = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'RBAC-01',
      name: 'Denied Customer',
    });
    assert.equal(deniedCreate.status, 403);

    // 4. Multiple-role union computation grants unioned deduplicated permissions
    const unioned = resolveEffectivePermissions({
      userStatus: 'ACTIVE',
      assignedRoles: [
        {
          roleId: 'role-1',
          roleCode: 'CUSTOM_READER',
          roleIsActive: true,
          permissions: [{ key: 'crm.customers.read', isActive: true }],
        },
        {
          roleId: 'role-2',
          roleCode: 'CUSTOM_EDITOR',
          roleIsActive: true,
          permissions: [
            { key: 'crm.customers.read', isActive: true },
            { key: 'crm.customers.create', isActive: true },
            { key: 'crm.customers.update', isActive: true },
          ],
        },
      ],
    });
    assert.deepEqual(unioned, [
      'crm.customers.create',
      'crm.customers.read',
      'crm.customers.update',
    ]);

    currentUser = {
      id: USER_ID,
      email: 'unioned@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [
        { id: 'role-1', code: 'CUSTOM_READER', name: 'Custom Reader' },
        { id: 'role-2', code: 'CUSTOM_EDITOR', name: 'Custom Editor' },
      ],
      permissions: unioned,
    };

    const allowedCreate = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'UNION-01',
      name: 'Union Role Customer',
    });
    assert.equal(allowedCreate.status, 201);

    const allowedPatch = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${allowedCreate.body.data.id}`,
      { name: 'Union Role Updated' },
    );
    assert.equal(allowedPatch.status, 200);

    const allowedContactCreate = await httpJson(
      app,
      'POST',
      `/api/v1/customers/${allowedCreate.body.data.id}/contacts`,
      { name: 'Union Contact', isPrimary: true },
    );
    assert.equal(allowedContactCreate.status, 201);

    const allowedPrimary = await httpJson(
      app,
      'PATCH',
      `/api/v1/customers/${allowedCreate.body.data.id}/contacts/${allowedContactCreate.body.data.id}/primary`,
    );
    assert.equal(allowedPrimary.status, 200);
  });
});

describe('Phase 2B.1 Customer & Contact Operational Integrity Audit (mocked repo & Express 5)', () => {
  it('A: serializes concurrent primary-contact switches per customer and rolls back failed promotion cleanly', async () => {
    const store = createInMemoryCustomerRepo();
    const auditRecords: Array<Record<string, unknown>> = [];

    // Async mutex + transactional state snapshot rollback simulator
    let txLock: Promise<void> = Promise.resolve();
    const runTransactional = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
      const prev = txLock;
      let release!: () => void;
      txLock = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;

      const customerSnapshot = store.customers.map((c) => ({ ...c }));
      const contactSnapshot = store.contacts.map((c) => ({ ...c }));
      const auditCount = auditRecords.length;
      try {
        return await fn({} as DatabaseTransaction);
      } catch (err) {
        store.customers.splice(0, store.customers.length, ...customerSnapshot);
        store.contacts.splice(0, store.contacts.length, ...contactSnapshot);
        auditRecords.splice(auditCount);
        throw err;
      } finally {
        release();
      }
    };

    const service = createCustomerService({
      customerRepo: store.repo,
      auditService: {
        async record(entry) {
          auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
      runInTransaction: runTransactional,
    });

    const actor = { userId: USER_ID, ipAddress: '10.0.0.10', userAgent: 'AuditRunner' };
    const cust = await service.createCustomer({ customerCode: 'CONC-01', name: 'Concurrency Co' }, actor);
    const c1 = await service.createCustomerContact(cust.id, { name: 'Contact 1', isPrimary: true }, actor);
    const c2 = await service.createCustomerContact(cust.id, { name: 'Contact 2', isPrimary: false }, actor);
    const c3 = await service.createCustomerContact(cust.id, { name: 'Contact 3', isPrimary: false }, actor);

    // 1. Concurrent simultaneous primary switches -> serialized cleanly, strictly ONE active primary
    await Promise.all([
      service.setPrimaryContact(cust.id, c2.id, actor),
      service.setPrimaryContact(cust.id, c3.id, actor),
    ]);
    const afterConcurrent = await service.listCustomerContacts(cust.id);
    const activePrimaries = afterConcurrent.filter((c) => c.isPrimary && c.isActive);
    assert.equal(activePrimaries.length, 1);
    assert.equal(activePrimaries[0].id, c3.id);

    // 2. Failed promotion rolls back demotion so customer is NOT left without a primary contact
    const failingPromotionRepo: CustomerRepositoryContract = {
      ...store.repo,
      async updateContact(customerId, contactId, input, actorUserId, tx) {
        if (contactId === c1.id && input.isPrimary) {
          throw new Error('Simulated DB promotion failure');
        }
        return store.repo.updateContact(customerId, contactId, input, actorUserId, tx);
      },
    };
    const failingService = createCustomerService({
      customerRepo: failingPromotionRepo,
      auditService: {
        async record(entry) {
          auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
      runInTransaction: runTransactional,
    });

    await assert.rejects(() => failingService.setPrimaryContact(cust.id, c1.id, actor));
    const afterRollback = await service.listCustomerContacts(cust.id);
    const primariesAfterFailure = afterRollback.filter((c) => c.isPrimary && c.isActive);
    assert.equal(primariesAfterFailure.length, 1);
    assert.equal(primariesAfterFailure[0].id, c3.id);
  });

  it('B: guarantees audit log atomicity and accurate promoted + demoted before/after snapshots', async () => {
    const store = createInMemoryCustomerRepo();
    const auditRecords: Array<Record<string, unknown>> = [];
    let shouldFailAudit = false;

    const runTransactional = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
      const customerSnapshot = store.customers.map((c) => ({ ...c }));
      const contactSnapshot = store.contacts.map((c) => ({ ...c }));
      const auditCount = auditRecords.length;
      try {
        return await fn({} as DatabaseTransaction);
      } catch (err) {
        store.customers.splice(0, store.customers.length, ...customerSnapshot);
        store.contacts.splice(0, store.contacts.length, ...contactSnapshot);
        auditRecords.splice(auditCount);
        throw err;
      }
    };

    const service = createCustomerService({
      customerRepo: store.repo,
      auditService: {
        async record(entry) {
          if (shouldFailAudit) {
            throw new Error('Simulated audit log write failure');
          }
          auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
      runInTransaction: runTransactional,
    });

    const actor = { userId: USER_ID, ipAddress: '192.168.1.50', userAgent: 'AuditBrowser/1.0' };
    const cust = await service.createCustomer({ customerCode: 'AUD-01', name: 'Audit Co' }, actor);
    const c1 = await service.createCustomerContact(cust.id, { name: 'Primary One', isPrimary: true }, actor);
    const c2 = await service.createCustomerContact(cust.id, { name: 'Primary Two', isPrimary: false }, actor);

    auditRecords.length = 0;
    await service.setPrimaryContact(cust.id, c2.id, actor);

    // Captures BOTH demoted contact update AND promoted primary switch with actor/IP/UA
    const demotedAudit = auditRecords.find(
      (a) => a.action === 'CUSTOMER_CONTACT_UPDATED' && a.entityId === c1.id,
    );
    assert.ok(demotedAudit);
    assert.equal((demotedAudit.previousValues as any).isPrimary, true);
    assert.equal((demotedAudit.updatedValues as any).isPrimary, false);
    assert.equal(demotedAudit.ipAddress, '192.168.1.50');
    assert.equal(demotedAudit.userAgent, 'AuditBrowser/1.0');

    const promotedAudit = auditRecords.find(
      (a) => a.action === 'CUSTOMER_PRIMARY_CONTACT_CHANGED' && a.entityId === c2.id,
    );
    assert.ok(promotedAudit);
    assert.equal((promotedAudit.previousValues as any).previousPrimaryContactId, c1.id);
    assert.equal((promotedAudit.updatedValues as any).primaryContactId, c2.id);

    // Audit failure rolls back business mutation atomically (c2 remains primary, c1 stays non-primary)
    shouldFailAudit = true;
    await assert.rejects(() => service.setPrimaryContact(cust.id, c1.id, actor));
    const contactsNow = await service.listCustomerContacts(cust.id);
    assert.equal(contactsNow.find((c) => c.id === c2.id)?.isPrimary, true);
    assert.equal(contactsNow.find((c) => c.id === c1.id)?.isPrimary, false);
  });

  it('C: enforces strict PATCH semantics (omitted preserved, nullable cleared on null, non-nullable rejects null)', async () => {
    const { buildApp } = createHarness();
    const user: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => user);

    const created = await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'PATCH-01',
      name: 'Patch Co',
      legalName: 'Patch Co Pvt Ltd',
      gstin: '24AABCP1234F1Z5',
      pan: 'AABCP1234F',
      paymentTerms: 'Net 30',
      creditDays: 30,
    });
    assert.equal(created.status, 201);
    const id = created.body.data.id as string;

    // Explicit null clears nullable fields while preserving omitted fields
    const clearNullable = await httpJson(app, 'PATCH', `/api/v1/customers/${id}`, {
      gstin: null,
      creditDays: null,
    });
    assert.equal(clearNullable.status, 200);
    assert.equal(clearNullable.body.data.gstin, null);
    assert.equal(clearNullable.body.data.creditDays, null);
    assert.equal(clearNullable.body.data.pan, 'AABCP1234F');
    assert.equal(clearNullable.body.data.paymentTerms, 'Net 30');

    // Non-nullable fields reject null -> 400
    for (const badBody of [
      { name: null },
      { customerCode: null },
      { customerType: null },
      { billingCountry: null },
      { currency: null },
      { isActive: null },
      {},
    ]) {
      const badRes = await httpJson(app, 'PATCH', `/api/v1/customers/${id}`, badBody);
      assert.equal(badRes.status, 400);
    }

    // Contact PATCH semantics + inactive primary protection
    const cRes = await httpJson(app, 'POST', `/api/v1/customers/${id}/contacts`, {
      name: 'Patch Contact',
      designation: 'Buyer',
      email: 'buyer@patch.in',
      isPrimary: true,
    });
    const cid = cRes.body.data.id as string;

    const clearContactEmail = await httpJson(app, 'PATCH', `/api/v1/customers/${id}/contacts/${cid}`, {
      email: null,
    });
    assert.equal(clearContactEmail.status, 200);
    assert.equal(clearContactEmail.body.data.email, null);
    assert.equal(clearContactEmail.body.data.designation, 'Buyer');
    assert.equal(clearContactEmail.body.data.isPrimary, true);

    for (const badContactBody of [{ name: null }, { isPrimary: null }, { isActive: null }, {}]) {
      const badRes = await httpJson(app, 'PATCH', `/api/v1/customers/${id}/contacts/${cid}`, badContactBody);
      assert.equal(badRes.status, 400);
    }

    const deactWithPrimary = await httpJson(app, 'PATCH', `/api/v1/customers/${id}/contacts/${cid}`, {
      isActive: false,
      isPrimary: true,
    });
    assert.equal(deactWithPrimary.status, 400);
  });

  it('D & E: enforces search/isActive safety, Express 5 query/params/body validation, and zero prototype mutation', async () => {
    const { buildApp } = createHarness();
    const user: AuthenticatedUser = {
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.customers.create', 'crm.customers.update'],
    };
    const app = buildApp(() => user);
    app.get('/unvalidated-query-check', (req, res) => {
      res.status(200).json({ query: req.query });
    });

    await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'SRCH-ACT',
      name: 'Shared Keyword Active',
      isActive: true,
    });
    await httpJson(app, 'POST', '/api/v1/customers', {
      customerCode: 'SRCH-INACT',
      name: 'Shared Keyword Inactive',
      isActive: false,
    });

    // Search + isActive=true does not expose matching inactive record or any internal secrets
    const activeSearch = await httpJson(
      app,
      'GET',
      '/api/v1/customers?search=Shared%20Keyword&isActive=true&page=1&limit=10',
    );
    assert.equal(activeSearch.status, 200);
    assert.equal(activeSearch.body.data.length, 1);
    assert.equal(activeSearch.body.data[0].customerCode, 'SRCH-ACT');
    assert.equal('passwordHash' in activeSearch.body.data[0], false);

    // Express 5 validateRequest rejects invalid query/params cleanly with 400 (never 500)
    assert.equal((await httpJson(app, 'GET', '/api/v1/customers?page=0')).status, 400);
    assert.equal((await httpJson(app, 'GET', '/api/v1/customers?limit=500')).status, 400);
    assert.equal((await httpJson(app, 'GET', '/api/v1/customers?isActive=maybe')).status, 400);
    assert.equal((await httpJson(app, 'GET', '/api/v1/customers/not-a-uuid')).status, 400);

    // Subsequent unvalidated Express 5 request still has intact native req.query getter
    const unvalidated = await httpJson(app, 'GET', '/unvalidated-query-check?foo=bar');
    assert.equal(unvalidated.status, 200);
    assert.equal(unvalidated.body.query.foo, 'bar');
  });
});
