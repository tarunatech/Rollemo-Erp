import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { createRbacAdminService } from '../modules/admin/rbacAdmin.service.js';
import { createUserAdminService } from '../modules/admin/userAdmin.service.js';
import { createAuditLogRepository } from '../modules/audit/auditLog.repository.js';
import { createAuditLogService } from '../modules/audit/auditLog.service.js';
import {
  computePeriodLabel,
  createDocumentSequenceService,
  DEFAULT_DOCUMENT_SEQUENCES,
  formatDocumentNumber,
} from '../modules/document-sequences/documentSequence.service.js';
import { createNotificationService } from '../modules/notifications/notification.service.js';
import { createOrganizationService } from '../modules/organization/organization.service.js';
import { createSettingsService } from '../modules/organization/settings.service.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const mockTx = {} as DatabaseTransaction;
const runInTransaction = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> =>
  fn(mockTx);

const superAdminUser: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [{ id: 'role-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
  permissions: ['admin.users.create', 'admin.users.update', 'admin.roles.manage'],
};

const regularAdminUser: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'manager@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [{ id: 'role-mgr', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
  permissions: ['admin.users.create', 'admin.users.update'],
};

describe('Phase 1 ERP Administration Schemas', () => {
  it('defines organizations, organization_settings, document_sequences, audit_logs, and notifications tables', () => {
    const tables = [
      ['organizations', schema.organizations],
      ['organization_settings', schema.organizationSettings],
      ['document_sequences', schema.documentSequences],
      ['audit_logs', schema.auditLogs],
      ['notifications', schema.notifications],
    ] as const;

    for (const [name, table] of tables) {
      assert.equal(getTableConfig(table).name, name);
    }

    const empCols = getTableConfig(schema.employeeProfiles).columns.map((c) => c.name);
    assert.ok(empCols.includes('department'));
    assert.ok(empCols.includes('email'));
    assert.ok(empCols.includes('employment_status'));
  });
});

describe('Phase 1 Organization Profile Service', () => {
  it('retrieves and updates primary organization profile while recording audit logs', async () => {
    let storedOrg: any = null;
    const recordedAudits: any[] = [];

    const service = createOrganizationService({
      orgRepo: {
        async getPrimary() {
          return storedOrg;
        },
        async upsertPrimary(input) {
          storedOrg = {
            id: 'org-1',
            ...input,
            gstin: input.gstin ?? null,
            registeredAddress: input.registeredAddress ?? null,
            state: input.state ?? null,
            city: input.city ?? null,
            contactEmail: input.contactEmail ?? null,
            contactNumber: input.contactNumber ?? null,
            website: input.website ?? null,
            isActive: input.isActive ?? true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          return storedOrg;
        },
      },
      auditService: {
        async record(entry) {
          recordedAudits.push(entry);
          return entry as any;
        },
      },
      notifyService: {
        async notifyAdmins() {
          return [];
        },
      },
      runInTransaction,
    });

    const initial = await service.getOrganization();
    assert.equal(initial.legalName, 'Rollamo Die & Tool Pvt. Ltd.');

    const updated = await service.updateOrganization(
      {
        name: 'Rollamo Die & Tool',
        legalName: 'Rollamo Die & Tool Pvt. Ltd.',
        code: 'ROLLAMO-ENG',
        gstin: '24AABCR1234F1Z5',
        country: 'India',
        state: 'Gujarat',
        city: 'Vadodara',
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
      },
      { userId: superAdminUser.id },
    );

    assert.equal(updated.gstin, '24AABCR1234F1Z5');
    assert.equal(recordedAudits.length, 1);
    assert.equal(recordedAudits[0].action, 'ORGANIZATION_UPDATED');
  });
});

describe('Phase 1 User & RBAC Administration', () => {
  it('prevents non-SUPER_ADMIN from assigning SUPER_ADMIN role', async () => {
    const service = createUserAdminService({
      userAdminRepo: {
        listUsers: async () => ({ items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } }),
        findByIdBasic: async () => ({
          id: 'target-user',
          email: 'target@rollamo.in',
          status: 'ACTIVE',
          lastLoginAt: null,
          passwordChangedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        createUser: async () => ({
          id: 'target-user',
          email: 'target@rollamo.in',
          status: 'ACTIVE',
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        updateUser: async () => null,
        replaceUserRoles: async () => {},
        countActiveSuperAdminsExcluding: async () => 1,
        findRolesByIds: async () => [
          { id: 'role-sa', code: 'SUPER_ADMIN', name: 'Super Admin', isSystem: true, isActive: true },
        ],
      },
      authUserRepo: {
        findByNormalizedEmail: async () => null,
        findAuthoritativeContextById: async () => null,
        updateLastLogin: async () => {},
        updatePasswordHash: async () => {},
      },
      runInTransaction,
    });

    await assert.rejects(
      () =>
        service.assignRoles('target-user', ['role-sa'], regularAdminUser, {
          userId: regularAdminUser.id,
        }),
      /Only Super Admin can assign the SUPER_ADMIN role/,
    );
  });

  it('prevents removing critical permissions from SUPER_ADMIN role', async () => {
    const service = createRbacAdminService({
      rbacRepo: {
        listRoles: async () => [],
        findRoleById: async () => ({
          id: 'role-sa',
          code: 'SUPER_ADMIN',
          name: 'Super Admin',
          description: null,
          isSystem: true,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          permissions: [],
        }),
        findRoleByCode: async () => null,
        createRole: async () => ({} as any),
        updateRole: async () => null,
        replaceRolePermissions: async () => {},
        listPermissions: async () => [],
        findPermissionsByIds: async () => [
          {
            id: 'p1',
            key: 'dashboard.overview.read',
            module: 'dashboard',
            resource: 'overview',
            action: 'read',
            description: null,
            isActive: true,
          },
        ],
      },
      runInTransaction,
    });

    await assert.rejects(
      () => service.assignPermissions('role-sa', ['p1'], { userId: superAdminUser.id }),
      /Cannot remove critical system permission/,
    );
  });
});

describe('Phase 1 System Settings Service', () => {
  it('validates and persists settings across categories and rejects unknown keys', async () => {
    const store = new Map<string, any>();
    const audits: any[] = [];

    const service = createSettingsService({
      settingsRepo: {
        async list(category) {
          return Array.from(store.values()).filter((s) => !category || s.category === category);
        },
        async findByKey(key) {
          return store.get(key) ?? null;
        },
        async upsert(input) {
          const rec = {
            id: `setting-${input.key}`,
            ...input,
            description: input.description ?? null,
            isPublic: input.isPublic ?? false,
            updatedBy: input.updatedBy ?? null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          store.set(input.key, rec);
          return rec;
        },
      },
      auditService: {
        async record(entry) {
          audits.push(entry);
          return entry as any;
        },
      },
      notifyService: {
        async notifyAdmins() {
          return [];
        },
      },
      runInTransaction,
    });

    const initial = await service.listSettings('FINANCIAL');
    assert.ok(initial.some((s) => s.key === 'finance.tax_regime' && s.value === 'GST'));

    await assert.rejects(
      () => service.updateSettings([{ key: 'unknown.secret_key', value: 'x' }], { userId: superAdminUser.id }),
      /Unsupported setting key/,
    );

    const updated = await service.updateSettings(
      [{ key: 'security.password_min_length', value: 14 }],
      { userId: superAdminUser.id },
    );
    assert.equal(updated[0]?.value, 14);
    assert.equal(audits.length, 1);
  });
});

describe('Phase 1 Document Numbering Service', () => {
  it('computes calendar/financial year periods and allocates concurrent numbers safely', async () => {
    assert.equal(computePeriodLabel('CALENDAR_YEAR', new Date('2026-06-15T00:00:00Z')), '2026');
    assert.equal(computePeriodLabel('FINANCIAL_YEAR', new Date('2026-04-01T00:00:00Z')), '2026-27');
    assert.equal(computePeriodLabel('FINANCIAL_YEAR', new Date('2026-03-31T00:00:00Z')), '2025-26');
    assert.equal(formatDocumentNumber('ENQ', '2026', 1, 6), 'ENQ-2026-000001');

    let seqState = {
      id: 'seq-enq',
      documentType: 'ENQUIRY',
      prefix: 'ENQ',
      padding: 6,
      resetCycle: 'CALENDAR_YEAR' as const,
      currentPeriod: '2026',
      nextNumber: 1,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Simulate serialized row lock queue for concurrent requests
    let lockChain = Promise.resolve();
    const service = createDocumentSequenceService({
      now: () => new Date('2026-06-15T00:00:00Z'),
      runInTransaction: async (fn) => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          return await fn(mockTx);
        } finally {
          release();
        }
      },
      sequenceRepo: {
        list: async () => [seqState],
        findByType: async () => seqState,
        findByTypeForUpdate: async () => ({ ...seqState }),
        upsert: async (input) => ({ ...seqState, ...input }),
        advanceSequence: async (_id, period, nextNumber) => {
          seqState = { ...seqState, currentPeriod: period, nextNumber };
          return seqState;
        },
      },
    });

    const results = await Promise.all([
      service.allocateNextNumber('ENQUIRY'),
      service.allocateNextNumber('ENQUIRY'),
      service.allocateNextNumber('ENQUIRY'),
    ]);

    assert.deepEqual(
      results.map((r) => r.documentNumber),
      ['ENQ-2026-000001', 'ENQ-2026-000002', 'ENQ-2026-000003'],
    );
  });

  it('seeds missing default document sequences (including RFQ) without overwriting existing ones', async () => {
    const store = new Map<string, any>([
      [
        'ENQUIRY',
        {
          id: 'seq-enq',
          documentType: 'ENQUIRY',
          prefix: 'CUSTOM-ENQ',
          padding: 5,
          resetCycle: 'CALENDAR_YEAR' as const,
          currentPeriod: '2026',
          nextNumber: 42,
          isActive: true,
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        },
      ],
    ]);

    const service = createDocumentSequenceService({
      now: () => new Date('2026-06-15T00:00:00Z'),
      runInTransaction,
      sequenceRepo: {
        list: async () => Array.from(store.values()),
        findByType: async (t) => store.get(t) ?? null,
        findByTypeForUpdate: async (t) => store.get(t) ?? null,
        upsert: async (input) => {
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
          store.set(input.documentType, rec);
          return rec;
        },
        advanceSequence: async (id, period, nextNumber) => {
          for (const rec of store.values()) {
            if (rec.id === id) {
              rec.currentPeriod = period;
              rec.nextNumber = nextNumber;
              return rec;
            }
          }
          throw new Error('Sequence not found');
        },
      },
    });

    const seeded = await service.ensureDefaultsSeeded();
    assert.equal(seeded.length, DEFAULT_DOCUMENT_SEQUENCES.length);
    assert.equal(store.get('ENQUIRY')?.prefix, 'CUSTOM-ENQ');
    assert.equal(store.get('ENQUIRY')?.nextNumber, 42);
    assert.equal(store.get('RFQ')?.prefix, 'RFQ');
    assert.equal(store.get('RFQ')?.currentPeriod, '2026');
    assert.equal(store.get('RFQ')?.isActive, true);

    const allocated = await service.allocateNextNumber('RFQ');
    assert.equal(allocated.documentNumber, 'RFQ-2026-000001');
  });
});

describe('Phase 1 Audit Logs & Notifications', () => {
  it('redacts sensitive fields from audit log payloads', async () => {
    let insertedValues: any = null;
    const repo = createAuditLogRepository(() => ({
      insert: () => ({
        values: (vals: any) => {
          insertedValues = vals;
          return {
            returning: async () => [{ id: 'a1', ...vals, createdAt: new Date() }],
          };
        },
      }),
    }) as any);

    const service = createAuditLogService({ auditLogRepo: repo });
    await service.record({
      actorUserId: superAdminUser.id,
      action: 'USER_CREATED',
      module: 'users',
      entityType: 'user',
      entityId: 'u-1',
      updatedValues: {
        email: 'new@rollamo.in',
        password: 'SuperSecretPassword123',
        refreshToken: 'secret-token',
      },
    });

    assert.equal(insertedValues.updatedValues.email, 'new@rollamo.in');
    assert.equal(insertedValues.updatedValues.password, '[REDACTED]');
    assert.equal(insertedValues.updatedValues.refreshToken, '[REDACTED]');
  });

  it('persists notifications and emits Socket.IO event to recipient user room', async () => {
    const emitted: Array<{ userId: string; event: string; payload: any }> = [];
    const stored: any[] = [];

    const service = createNotificationService({
      emitToUser: (userId, event, payload) => {
        emitted.push({ userId, event, payload });
      },
      notificationRepo: {
        async insert(input) {
          const item = {
            id: `notif-${stored.length + 1}`,
            recipientUserId: input.recipientUserId,
            category: input.category ?? 'ADMIN',
            title: input.title,
            message: input.message,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
            isRead: false,
            readAt: null,
            createdAt: new Date(),
          };
          stored.push(item);
          return item;
        },
        async insertMany(inputs) {
          return Promise.all(inputs.map((i) => this.insert(i)));
        },
        async listForUser() {
          return { items: stored, meta: { page: 1, limit: 25, total: stored.length, totalPages: 1 } };
        },
        async countUnreadForUser() {
          return stored.filter((s) => !s.isRead).length;
        },
        async markRead(_userId, id) {
          const found = stored.find((s) => s.id === id);
          if (!found) return null;
          found.isRead = true;
          found.readAt = new Date();
          return found;
        },
        async markAllRead() {
          return stored.length;
        },
        async findAdminRecipientIds() {
          return [superAdminUser.id];
        },
      },
    });

    const created = await service.createNotification({
      recipientUserId: superAdminUser.id,
      category: 'SECURITY',
      title: 'Role Updated',
      message: 'Your role permissions changed',
    });

    assert.equal(created.isRead, false);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0]?.userId, superAdminUser.id);
    assert.equal(emitted[0]?.event, 'notification:new');
  });
});
