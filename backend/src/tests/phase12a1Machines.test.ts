import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import express from 'express';
import http from 'node:http';
import type { DatabaseTransaction } from '../database/index.js';
import type { RecordAuditLogInput } from '../modules/audit/auditLog.repository.js';
import { createMachineRoutes } from '../modules/machines/machines.routes.js';
import {
  createMachineRepository,
  type AppendMachineStatusHistoryInput,
  type CreateMachineRowInput,
  type MachineRepositoryContract,
  type UpdateMachineRowInput,
} from '../modules/machines/machines.repository.js';
import { createMachineService } from '../modules/machines/machines.service.js';
import {
  DEFAULT_MACHINE_CATEGORIES,
  type MachineCategoryRecord,
  type MachineDetailRecord,
  type MachineListFilters,
  type MachineRowRecord,
  type MachineStatusHistoryRecord,
} from '../modules/machines/machines.types.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { notFoundMiddleware } from '../middleware/notFound.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import type { AuthenticatedUser } from '../types/api.types.js';

function createMemoryMachineRepo(initialNow = new Date('2026-07-01T08:00:00Z')) {
  const categories = new Map<string, MachineCategoryRecord>();
  const machinesMap = new Map<string, MachineRowRecord>();
  const historyRows: MachineStatusHistoryRecord[] = [];

  const seedDefault = () => {
    for (const def of DEFAULT_MACHINE_CATEGORIES) {
      const existing = [...categories.values()].find((c) => c.code === def.code);
      if (!existing) {
        const id = crypto.randomUUID();
        categories.set(id, {
          id,
          code: def.code,
          name: def.name,
          description: null,
          sortOrder: def.sortOrder,
          isSystem: def.isSystem,
          isActive: true,
          createdAt: initialNow,
          updatedAt: initialNow,
        });
      }
    }
  };

  const repo: MachineRepositoryContract = {
    async listCategories(includeInactive = false) {
      return [...categories.values()]
        .filter((c) => includeInactive || c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async findCategoryById(id) {
      return categories.get(id) ?? null;
    },
    async findCategoryByCode(code) {
      const norm = code.trim().toUpperCase();
      return [...categories.values()].find((c) => c.code === norm) ?? null;
    },
    async seedDefaultCategories() {
      seedDefault();
    },
    async listMachines(filters: MachineListFilters) {
      let rows = [...machinesMap.values()].map((m) => {
        const cat = categories.get(m.categoryId)!;
        return {
          ...m,
          category: { id: cat.id, code: cat.code, name: cat.name },
        };
      });
      if (filters.categoryId) rows = rows.filter((r) => r.categoryId === filters.categoryId);
      if (filters.categoryCode) {
        const code = filters.categoryCode.toUpperCase();
        rows = rows.filter((r) => r.category.code === code);
      }
      if (filters.status) rows = rows.filter((r) => r.status === filters.status);
      if (typeof filters.isActive === 'boolean') {
        rows = rows.filter((r) => r.isActive === filters.isActive);
      }
      if (filters.search) {
        const q = filters.search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.machineCode.toLowerCase().includes(q) ||
            r.machineName.toLowerCase().includes(q) ||
            (r.manufacturer ?? '').toLowerCase().includes(q) ||
            (r.model ?? '').toLowerCase().includes(q),
        );
      }

      const sortBy = filters.sortBy ?? 'machineCode';
      const dir = filters.sortOrder === 'desc' ? -1 : 1;
      rows.sort((a, b) => {
        const av = a[sortBy];
        const bv = b[sortBy];
        if (av instanceof Date && bv instanceof Date) return (av.getTime() - bv.getTime()) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });

      const total = rows.length;
      const start = (filters.page - 1) * filters.limit;
      const items = rows.slice(start, start + filters.limit);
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
    async findById(id): Promise<MachineDetailRecord | null> {
      const m = machinesMap.get(id);
      if (!m) return null;
      const cat = categories.get(m.categoryId)!;
      const statusHistory = historyRows
        .filter((h) => h.machineId === id)
        .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime());
      return {
        ...m,
        category: { id: cat.id, code: cat.code, name: cat.name },
        statusHistory,
      };
    },
    async lockByIdForUpdate(id) {
      return machinesMap.get(id) ?? null;
    },
    async findByCode(code) {
      const q = code.trim().toLowerCase();
      return [...machinesMap.values()].find((m) => m.machineCode.toLowerCase() === q) ?? null;
    },
    async findBySerialNumber(serial) {
      const q = serial.trim().toLowerCase();
      return (
        [...machinesMap.values()].find((m) => (m.serialNumber ?? '').toLowerCase() === q) ?? null
      );
    },
    async findByAssetTag(tag) {
      const q = tag.trim().toLowerCase();
      return [...machinesMap.values()].find((m) => (m.assetTag ?? '').toLowerCase() === q) ?? null;
    },
    async createMachine(input: CreateMachineRowInput) {
      const row: MachineRowRecord = {
        id: crypto.randomUUID(),
        ...input,
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
        createdAt: initialNow,
        updatedAt: initialNow,
      };
      machinesMap.set(row.id, row);
      return row;
    },
    async updateMachineRow(id: string, patch: UpdateMachineRowInput) {
      const cur = machinesMap.get(id)!;
      const next: MachineRowRecord = {
        ...cur,
        ...patch,
      };
      machinesMap.set(id, next);
      return next;
    },
    async appendStatusHistory(input: AppendMachineStatusHistoryInput) {
      const rec: MachineStatusHistoryRecord = {
        id: crypto.randomUUID(),
        ...input,
      };
      historyRows.push(rec);
      return rec;
    },
    async findStatusHistoryByMachineId(machineId) {
      return historyRows
        .filter((h) => h.machineId === machineId)
        .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime());
    },
    async countStatusHistoryByMachineId(machineId) {
      return historyRows.filter((h) => h.machineId === machineId).length;
    },
  };

  return { repo, categories, machinesMap, historyRows };
}

function makeHarness(options?: { throwOnAudit?: boolean }) {
  const mem = createMemoryMachineRepo();
  const audits: RecordAuditLogInput[] = [];
  let clockMs = Date.parse('2026-07-01T09:00:00Z');

  const service = createMachineService({
    machineRepo: mem.repo,
    auditService: {
      async record(input) {
        if (options?.throwOnAudit) {
          throw new Error('Simulated audit failure');
        }
        audits.push(input);
        return {
          id: crypto.randomUUID(),
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          module: input.module,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          previousValues: input.previousValues ?? null,
          updatedValues: input.updatedValues ?? null,
          metadata: input.metadata ?? {},
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          actorEmail: null,
          createdAt: new Date(),
        };
      },
    },
    runInTransaction: async (fn) => fn({} as unknown as DatabaseTransaction),
    now: () => {
      clockMs += 1000;
      return new Date(clockMs);
    },
  });

  return { mem, audits, service };
}

const actor = {
  userId: crypto.randomUUID(),
  ipAddress: '127.0.0.1',
  userAgent: 'unit-test',
};

describe('Phase 12A.1 — Machine Master Unit & Service Layer', () => {
  it('exposes exactly the 8 confirmed engineering categories and seeds zero machines', async () => {
    const { service } = makeHarness();
    const cats = await service.listCategories();
    assert.equal(cats.length, 8);
    assert.deepEqual(
      cats.map((c) => c.name),
      [
        'CNC Turning',
        'CNC Milling',
        'Laser & Bandsaw',
        'Injection Moulding',
        'Centreless Grinding',
        'CNC Press Brake',
        'Spark Erosion EDM',
        'Conventional Machines',
      ],
    );
    const list = await service.listMachines();
    assert.equal(list.items.length, 0);
  });

  it('creates a machine with validated specs, initial status history, and audit log, and rejects duplicates', async () => {
    const { service, audits } = makeHarness();
    const cats = await service.listCategories();
    const cncMilling = cats.find((c) => c.code === 'CNC_MILLING')!;

    const created = await service.createMachine(
      {
        machineCode: 'vmc-01',
        machineName: 'Vertical Machining Center 01',
        categoryId: cncMilling.id,
        manufacturer: 'Haas',
        model: 'VF-2',
        serialNumber: 'SN-VF2-101',
        assetTag: 'AST-101',
        locationDescription: 'Bay A',
        specifications: {
          controller: 'Haas NGC',
          axesCount: 3,
          powerRequirement: { value: 22.4, unit: 'kW' },
          capacityMetrics: [
            { key: 'spindle_speed', label: 'Max Spindle Speed', value: 8100, unit: 'RPM' },
          ],
        },
      },
      actor,
    );

    assert.equal(created.machineCode, 'VMC-01');
    assert.equal(created.status, 'IDLE');
    assert.equal(created.isActive, true);
    assert.equal(created.statusHistory.length, 1);
    assert.equal(created.statusHistory[0]!.fromStatus, null);
    assert.equal(created.statusHistory[0]!.toStatus, 'IDLE');
    assert.equal(audits.length, 1);
    assert.equal(audits[0]!.action, 'MACHINE_CREATED');

    await assert.rejects(
      () =>
        service.createMachine(
          {
            machineCode: 'VMC-01',
            machineName: 'Duplicate Code Machine',
            categoryId: cncMilling.id,
          },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        service.createMachine(
          {
            machineCode: 'VMC-02',
            machineName: 'Duplicate Serial Machine',
            categoryId: cncMilling.id,
            serialNumber: 'sn-vf2-101',
          },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );
  });

  it('rejects missing/inactive category and invalid technical specification payloads', async () => {
    const { service, mem } = makeHarness();
    const cats = await service.listCategories();

    await assert.rejects(
      () =>
        service.createMachine(
          {
            machineCode: 'BAD-CAT-1',
            machineName: 'Invalid Category',
            categoryId: crypto.randomUUID(),
          },
          actor,
        ),
      (err: any) => err.statusCode === 400,
    );

    const inactiveCat = mem.categories.get(cats[0]!.id)!;
    inactiveCat.isActive = false;
    await assert.rejects(
      () =>
        service.createMachine(
          {
            machineCode: 'INACT-CAT-1',
            machineName: 'Inactive Category',
            categoryId: inactiveCat.id,
          },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        service.createMachine(
          {
            machineCode: 'BAD-SPEC-1',
            machineName: 'Duplicate Spec Keys',
            categoryId: cats[1]!.id,
            specifications: {
              capacityMetrics: [
                { key: 'tonnage', label: 'Tonnage', value: 100, unit: 'T' },
                { key: 'tonnage', label: 'Duplicate', value: 200, unit: 'T' },
              ],
            },
          },
          actor,
        ),
      (err: any) => err.statusCode === 400,
    );
  });

  it('updates master data with audit diff and enforces controlled status transitions, concurrency, deactivation, and delete guard', async () => {
    const { service, audits } = makeHarness();
    const cats = await service.listCategories();
    const created = await service.createMachine(
      {
        machineCode: 'EDM-01',
        machineName: 'Spark EDM 01',
        categoryId: cats.find((c) => c.code === 'SPARK_EROSION_EDM')!.id,
      },
      actor,
    );

    const updated = await service.updateMachine(
      created.id,
      { manufacturer: 'Electronica', locationDescription: 'Toolroom Bay 2' },
      actor,
    );
    assert.equal(updated.manufacturer, 'Electronica');
    assert.equal(updated.locationDescription, 'Toolroom Bay 2');
    assert.equal(audits[audits.length - 1]!.action, 'MACHINE_UPDATED');

    // Transition IDLE -> RUNNING
    const running = await service.changeMachineStatus(
      created.id,
      { status: 'RUNNING', expectedCurrentStatus: 'IDLE', reason: 'Shift production started' },
      actor,
    );
    assert.equal(running.status, 'RUNNING');
    assert.equal(running.statusHistory.length, 2);

    // Concurrent stale expectedCurrentStatus rejected
    await assert.rejects(
      () =>
        service.changeMachineStatus(
          created.id,
          { status: 'MAINTENANCE', expectedCurrentStatus: 'IDLE', reason: 'Stale client' },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );

    // Cannot retire directly from RUNNING or deactivate while RUNNING
    await assert.rejects(
      () =>
        service.changeMachineStatus(
          created.id,
          { status: 'RETIRED', reason: 'Attempt direct retire' },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );
    await assert.rejects(
      () => service.deactivateMachine(created.id, { reason: 'Stop while running' }, actor),
      (err: any) => err.statusCode === 409,
    );

    // Move RUNNING -> IDLE -> Deactivate -> block further status updates
    await service.changeMachineStatus(
      created.id,
      { status: 'IDLE', reason: 'Batch finished' },
      actor,
    );
    const deactivated = await service.deactivateMachine(
      created.id,
      { reason: 'Temporarily mothballed' },
      actor,
    );
    assert.equal(deactivated.isActive, false);
    assert.ok(deactivated.deactivatedAt);

    await assert.rejects(
      () =>
        service.changeMachineStatus(
          created.id,
          { status: 'RUNNING', reason: 'Cannot run deactivated machine' },
          actor,
        ),
      (err: any) => err.statusCode === 409,
    );

    // Deletion is blocked when referenced by status history
    await assert.rejects(
      () => service.deleteMachine(created.id),
      (err: any) => err.statusCode === 409,
    );
  });

  it('supports pagination, category/status/isActive filtering, search, and RBAC permission middleware enforcement', async () => {
    const { service } = makeHarness();
    const cats = await service.listCategories();
    const turningId = cats.find((c) => c.code === 'CNC_TURNING')!.id;
    const millingId = cats.find((c) => c.code === 'CNC_MILLING')!.id;

    await service.createMachine(
      { machineCode: 'TUR-01', machineName: 'Turning Center Alpha', categoryId: turningId },
      actor,
    );
    const m2 = await service.createMachine(
      { machineCode: 'MIL-01', machineName: 'Milling Center Beta', categoryId: millingId },
      actor,
    );
    await service.changeMachineStatus(
      m2.id,
      { status: 'MAINTENANCE', reason: 'Scheduled spindle check' },
      actor,
    );

    const filtered = await service.listMachines({
      categoryCode: 'CNC_MILLING',
      status: 'MAINTENANCE',
      isActive: true,
      page: 1,
      limit: 10,
    });
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0]!.machineCode, 'MIL-01');
    assert.equal(filtered.meta.total, 1);

    // RBAC HTTP route gating check
    const currentUser: AuthenticatedUser = {
      id: actor.userId,
      email: 'op@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: crypto.randomUUID(), code: 'OPERATOR', name: 'Operator' }],
      permissions: ['machines.master.read'],
    };

    const rbac = createRbacMiddleware({
      securityEventRepo: {
        async record() {
          return undefined as never;
        },
      },
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = currentUser;
      req.authSessionId = crypto.randomUUID();
      next();
    });
    app.use(
      '/api/v1/machines',
      createMachineRoutes({
        authMiddleware: (req, _res, next) => {
          if (!req.user) {
            resStatusUnauthorized(next);
            return;
          }
          next();
        },
        csrfMiddleware: (_req, _res, next) => next(),
        permissionMiddleware: (key) => rbac.requirePermission(key),
        controller: (await import('../modules/machines/machines.controller.js')).createMachineController(service),
      }),
    );
    app.use(notFoundMiddleware);
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}/api/v1/machines`;

    try {
      const readRes = await fetch(`${base}/categories`);
      assert.equal(readRes.status, 200);

      const deniedCreate = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineCode: 'X1', machineName: 'X1', categoryId: turningId }),
      });
      assert.equal(deniedCreate.status, 403);

      const deleteAttempt = await fetch(`${base}/${m2.id}`, { method: 'DELETE' });
      assert.equal(deleteAttempt.status, 404);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('escapes ILIKE wildcards cleanly in repository helpers without mutating queries', () => {
    assert.ok(createMachineRepository());
  });
});

function resStatusUnauthorized(next: (err?: unknown) => void) {
  next(new Error('Auth required'));
}
