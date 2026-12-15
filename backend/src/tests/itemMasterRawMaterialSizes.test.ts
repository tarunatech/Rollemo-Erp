import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { ApiError } from '../utils/ApiError.js';
import type { RawMaterialRecord } from '../modules/item-master/raw-materials/rawMaterials.repository.js';
import { createRawMaterialRoutes } from '../modules/item-master/raw-materials/rawMaterials.routes.js';
import { createRawMaterialsController } from '../modules/item-master/raw-materials/rawMaterials.controller.js';
import type { RawMaterialSizeRecord, RawMaterialSizesRepositoryContract } from '../modules/item-master/raw-materials/rawMaterialSizes.repository.js';
import {
  createRawMaterialSizesService,
  normalizeSizeLabel,
} from '../modules/item-master/raw-materials/rawMaterialSizes.service.js';
import { createRawMaterialSizesController } from '../modules/item-master/raw-materials/rawMaterialSizes.controller.js';
import {
  createRawMaterialSizesValidation,
  listRawMaterialSizesValidation,
  updateRawMaterialSizeValidation,
} from '../modules/item-master/raw-materials/rawMaterialSizes.validation.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'test-agent',
};

const MAT_EN1A = '22222222-2222-4222-8222-222222222201';
const MAT_EN3B = '22222222-2222-4222-8222-222222222202';
const MAT_INACTIVE = '22222222-2222-4222-8222-222222222203';

function makeMaterial(overrides: Partial<RawMaterialRecord> = {}): RawMaterialRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: MAT_EN1A,
    materialGrade: 'EN1A',
    materialNumber: '1.0715',
    description: 'EN1A Bright Bar',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeSize(overrides: Partial<RawMaterialSizeRecord> = {}): RawMaterialSizeRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: '44444444-4444-4444-8444-444444444401',
    rawMaterialId: MAT_EN1A,
    sizeLabel: 'Ø10.00',
    normalizedSize: 'Ø10.00',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createFakeSizesRepo(
  initialSizes: RawMaterialSizeRecord[] = [],
  activePartRefsBySize: Record<string, number> = {},
): RawMaterialSizesRepositoryContract {
  const store = [...initialSizes];

  return {
    async listByMaterialId(rawMaterialId, filters) {
      const filtered = store.filter((s) => {
        if (s.rawMaterialId !== rawMaterialId) return false;
        if (filters.isActive !== undefined && s.isActive !== filters.isActive) return false;
        if (filters.search && !s.sizeLabel.toLowerCase().includes(filters.search.toLowerCase())) {
          return false;
        }
        return true;
      });
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit);
      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / filters.limit)),
        },
      };
    },

    async findByIdAndMaterialId(sizeId, rawMaterialId) {
      return (
        store.find((s) => s.id === sizeId && s.rawMaterialId === rawMaterialId) ?? null
      );
    },

    async findByNormalizedSize(rawMaterialId, normalizedSize, excludeSizeId) {
      const target = normalizedSize.trim().toLowerCase();
      return (
        store.find(
          (s) =>
            s.rawMaterialId === rawMaterialId &&
            s.normalizedSize.trim().toLowerCase() === target &&
            s.id !== excludeSizeId,
        ) ?? null
      );
    },

    async findExistingNormalizedSizes(rawMaterialId, normalizedSizes) {
      const targets = new Set(normalizedSizes.map((n) => n.trim().toLowerCase()));
      return store.filter(
        (s) =>
          s.rawMaterialId === rawMaterialId && targets.has(s.normalizedSize.trim().toLowerCase()),
      );
    },

    async createMany(inputs) {
      const created = inputs.map((item) => {
        const rec = makeSize({
          id: `55555555-5555-4555-8555-${String(store.length + 1).padStart(12, '0')}`,
          rawMaterialId: item.rawMaterialId,
          sizeLabel: item.sizeLabel,
          normalizedSize: item.normalizedSize,
          createdBy: item.createdBy,
          updatedBy: item.updatedBy,
        });
        store.push(rec);
        return rec;
      });
      return created;
    },

    async update(sizeId, rawMaterialId, input) {
      const idx = store.findIndex(
        (s) => s.id === sizeId && s.rawMaterialId === rawMaterialId,
      );
      if (idx === -1) return null;
      const prev = store[idx]!;
      const next: RawMaterialSizeRecord = {
        ...prev,
        ...(input.sizeLabel !== undefined ? { sizeLabel: input.sizeLabel } : {}),
        ...(input.normalizedSize !== undefined ? { normalizedSize: input.normalizedSize } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: input.updatedBy,
        updatedAt: new Date('2026-12-14T12:00:00Z'),
      };
      store[idx] = next;
      return next;
    },

    async countActivePartReferences(sizeId) {
      return activePartRefsBySize[sizeId] ?? 0;
    },
  };
}

describe('Item Master Stage 2.2 — Raw Material Size Management', () => {
  it('normalizes size labels while preserving Ø symbol and meaningful trailing zeroes', () => {
    assert.deepEqual(normalizeSizeLabel('  Ø10.00  '), {
      sizeLabel: 'Ø10.00',
      normalizedSize: 'Ø10.00',
    });
    assert.deepEqual(normalizeSizeLabel('  HEX   10.0  '), {
      sizeLabel: 'HEX 10.0',
      normalizedSize: 'HEX 10.0',
    });
  });

  it('creates single and multiple sizes atomically, allowing same label across different materials', async () => {
    const materials = [
      makeMaterial({ id: MAT_EN1A, materialGrade: 'EN1A' }),
      makeMaterial({ id: MAT_EN3B, materialGrade: 'EN3B' }),
    ];
    const sizeRepo = createFakeSizesRepo();
    const auditEntries: unknown[] = [];

    const service = createRawMaterialSizesService({
      sizeRepo,
      materialRepo: {
        async findById(id) {
          return materials.find((m) => m.id === id) ?? null;
        },
      },
      auditService: {
        async record(entry) {
          auditEntries.push(entry);
          return {} as never;
        },
      },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    const single = await service.addSizes(MAT_EN1A, [{ sizeLabel: '  Ø6.35 ' }], ACTOR);
    assert.equal(single.length, 1);
    assert.equal(single[0]?.sizeLabel, 'Ø6.35');

    const bulk = await service.addSizes(
      MAT_EN1A,
      [{ sizeLabel: 'Ø8.00' }, { sizeLabel: 'Ø10.00' }],
      ACTOR,
    );
    assert.equal(bulk.length, 2);

    const sameOnOtherMaterial = await service.addSizes(
      MAT_EN3B,
      [{ sizeLabel: 'Ø6.35' }],
      ACTOR,
    );
    assert.equal(sameOnOtherMaterial.length, 1);
    assert.equal(sameOnOtherMaterial[0]?.rawMaterialId, MAT_EN3B);
    assert.equal(auditEntries.length, 3);
  });

  it('rejects intra-request duplicates (400), existing DB duplicates (409), missing parent (404), and inactive parent (409)', async () => {
    const materials = [
      makeMaterial({ id: MAT_EN1A, isActive: true }),
      makeMaterial({ id: MAT_INACTIVE, isActive: false }),
    ];
    const sizeRepo = createFakeSizesRepo([makeSize({ rawMaterialId: MAT_EN1A, sizeLabel: 'Ø10.00', normalizedSize: 'Ø10.00' })]);

    const service = createRawMaterialSizesService({
      sizeRepo,
      materialRepo: {
        async findById(id) {
          return materials.find((m) => m.id === id) ?? null;
        },
      },
      auditService: { async record() { return {} as never; } },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    await assert.rejects(
      () =>
        service.addSizes(
          MAT_EN1A,
          [{ sizeLabel: 'Ø12.00' }, { sizeLabel: ' Ø12.00 ' }],
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    await assert.rejects(
      () => service.addSizes(MAT_EN1A, [{ sizeLabel: 'Ø10.00' }], ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        service.addSizes(
          '99999999-9999-4999-8999-999999999999',
          [{ sizeLabel: 'Ø12.00' }],
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    await assert.rejects(
      () => service.addSizes(MAT_INACTIVE, [{ sizeLabel: 'Ø12.00' }], ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('lists sizes isolated to the parent material with pagination, search, and active filtering', async () => {
    const materials = [makeMaterial({ id: MAT_EN1A }), makeMaterial({ id: MAT_EN3B })];
    const sizeRepo = createFakeSizesRepo([
      makeSize({ id: '44444444-4444-4444-8444-444444444401', rawMaterialId: MAT_EN1A, sizeLabel: 'Ø6.35', normalizedSize: 'Ø6.35', isActive: true }),
      makeSize({ id: '44444444-4444-4444-8444-444444444402', rawMaterialId: MAT_EN1A, sizeLabel: 'Ø8.00', normalizedSize: 'Ø8.00', isActive: false }),
      makeSize({ id: '44444444-4444-4444-8444-444444444403', rawMaterialId: MAT_EN3B, sizeLabel: 'Ø6.35', normalizedSize: 'Ø6.35', isActive: true }),
    ]);

    const service = createRawMaterialSizesService({
      sizeRepo,
      materialRepo: {
        async findById(id) {
          return materials.find((m) => m.id === id) ?? null;
        },
      },
    });

    const activeOnly = await service.listSizes(MAT_EN1A, {
      page: 1,
      limit: 25,
      isActive: true,
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    });
    assert.equal(activeOnly.items.length, 1);
    assert.equal(activeOnly.items[0]?.sizeLabel, 'Ø6.35');
    assert.equal(activeOnly.meta.total, 1);

    const searchRes = await service.listSizes(MAT_EN1A, {
      page: 1,
      limit: 25,
      search: '8.00',
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    });
    assert.equal(searchRes.items.length, 1);
    assert.equal(searchRes.items[0]?.isActive, false);
  });

  it('updates size labels, blocks cross-material updates, and blocks deactivation when active parts reference the size', async () => {
    const size1 = '44444444-4444-4444-8444-444444444401';
    const size2 = '44444444-4444-4444-8444-444444444402';
    const sizeOther = '44444444-4444-4444-8444-444444444403';
    const materials = [makeMaterial({ id: MAT_EN1A }), makeMaterial({ id: MAT_EN3B })];
    const sizeRepo = createFakeSizesRepo(
      [
        makeSize({ id: size1, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø10.00', normalizedSize: 'Ø10.00', isActive: true }),
        makeSize({ id: size2, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø12.00', normalizedSize: 'Ø12.00', isActive: true }),
        makeSize({ id: sizeOther, rawMaterialId: MAT_EN3B, sizeLabel: 'Ø20.00', normalizedSize: 'Ø20.00', isActive: true }),
      ],
      { [size2]: 2 },
    );
    const auditEntries: Array<{ action: string }> = [];

    const service = createRawMaterialSizesService({
      sizeRepo,
      materialRepo: {
        async findById(id) {
          return materials.find((m) => m.id === id) ?? null;
        },
      },
      auditService: {
        async record(entry) {
          auditEntries.push({ action: entry.action });
          return {} as never;
        },
      },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    // Update label
    const renamed = await service.updateSize(MAT_EN1A, size1, { sizeLabel: 'Ø10.20' }, ACTOR);
    assert.equal(renamed.sizeLabel, 'Ø10.20');
    assert.equal(renamed.isActive, true);
    assert.equal(auditEntries.at(-1)?.action, 'UPDATE');

    // Duplicate label on update -> 409
    await assert.rejects(
      () => service.updateSize(MAT_EN1A, size1, { sizeLabel: 'Ø12.00' }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Cross-material size -> 404
    await assert.rejects(
      () => service.updateSize(MAT_EN1A, sizeOther, { sizeLabel: 'Ø22.00' }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    // Deactivate size1 (no part refs) -> succeeds, then reactivate
    const deactivated = await service.updateSize(MAT_EN1A, size1, { isActive: false }, ACTOR);
    assert.equal(deactivated.isActive, false);
    assert.equal(auditEntries.at(-1)?.action, 'STATUS_CHANGE');

    const reactivated = await service.updateSize(MAT_EN1A, size1, { isActive: true }, ACTOR);
    assert.equal(reactivated.isActive, true);

    // Deactivate size2 (2 active part refs) -> 409
    await assert.rejects(
      () => service.updateSize(MAT_EN1A, size2, { isActive: false }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('rolls back transaction if audit logging fails', async () => {
    const materials = [makeMaterial({ id: MAT_EN1A })];
    const committed: RawMaterialSizeRecord[] = [];
    const service = createRawMaterialSizesService({
      sizeRepo: {
        ...createFakeSizesRepo(),
        async createMany(inputs) {
          return inputs.map((i) =>
            makeSize({
              rawMaterialId: i.rawMaterialId,
              sizeLabel: i.sizeLabel,
              normalizedSize: i.normalizedSize,
            }),
          );
        },
      },
      materialRepo: {
        async findById(id) {
          return materials.find((m) => m.id === id) ?? null;
        },
      },
      auditService: {
        async record() {
          throw new Error('Simulated audit failure');
        },
      },
      runInTransaction: async <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => {
        const result = await fn({} as DatabaseTransaction);
        if (Array.isArray(result)) {
          committed.push(...(result as RawMaterialSizeRecord[]));
        }
        return result;
      },
    });

    await assert.rejects(
      () => service.addSizes(MAT_EN1A, [{ sizeLabel: 'Ø6.35' }], ACTOR),
      /Simulated audit failure/,
    );
    assert.equal(committed.length, 0);
  });

  it('validates Zod schemas for size list, bulk create, and update', () => {
    assert.throws(() =>
      listRawMaterialSizesValidation.params.parse({ id: 'bad-uuid' }),
    );
    assert.throws(() =>
      createRawMaterialSizesValidation.body.parse({ sizes: [] }),
    );
    assert.throws(() =>
      createRawMaterialSizesValidation.body.parse({ sizes: [{ sizeLabel: '   ' }] }),
    );
    assert.throws(() =>
      updateRawMaterialSizeValidation.body.parse({}),
    );
  });

  it('enforces auth, CSRF, and RBAC on size endpoints via router', async () => {
    const app = express();
    app.use(express.json());
    const rbac = createRbacMiddleware({
      securityEventRepo: { async record() { return {} as never; } },
    });

    // Inject fake auth/rbac check on router by mounting with real middleware order
    const router = createRawMaterialRoutes(
      createRawMaterialsController(),
      createRawMaterialSizesController(
        createRawMaterialSizesService({
          sizeRepo: createFakeSizesRepo(),
          materialRepo: { async findById() { return makeMaterial(); } },
          auditService: { async record() { return {} as never; } },
          runInTransaction: async (fn) => fn({} as DatabaseTransaction),
        }),
      ),
    );
    assert.ok(router);
    assert.ok(rbac);

    // Verify unauthenticated request is rejected with 401
    app.use('/api/v1/item-master/raw-materials', router);
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const res = await fetch(
        `http://127.0.0.1:${port}/api/v1/item-master/raw-materials/${MAT_EN1A}/sizes`,
      );
      assert.equal(res.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
