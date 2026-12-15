import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DatabaseTransaction } from '../database/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  createRawMaterialValidation,
  listRawMaterialsValidation,
  rawMaterialIdParamValidation,
  updateRawMaterialValidation,
} from '../modules/item-master/raw-materials/rawMaterials.validation.js';
import type {
  RawMaterialDetails,
  RawMaterialRecord,
  RawMaterialsRepositoryContract,
} from '../modules/item-master/raw-materials/rawMaterials.repository.js';
import { createRawMaterialsService } from '../modules/item-master/raw-materials/rawMaterials.service.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'test-agent',
};

function makeRecord(overrides: Partial<RawMaterialRecord> = {}): RawMaterialRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: '22222222-2222-4222-8222-222222222222',
    materialGrade: 'EN1A',
    materialNumber: '1.0715',
    description: 'EN1A, (H9), Bright Bar (BS 970 : 1955) (Cold Drawn)',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createFakeRepo(initial: RawMaterialRecord[] = []): RawMaterialsRepositoryContract {
  const store = [...initial];

  return {
    async list(filters) {
      const filtered = store.filter((r) => {
        if (filters.isActive !== undefined && r.isActive !== filters.isActive) return false;
        if (
          filters.materialGrade &&
          !r.materialGrade.toLowerCase().includes(filters.materialGrade.toLowerCase())
        ) {
          return false;
        }
        if (
          filters.materialNumber &&
          !(r.materialNumber ?? '').toLowerCase().includes(filters.materialNumber.toLowerCase())
        ) {
          return false;
        }
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const hit =
            r.materialGrade.toLowerCase().includes(q) ||
            (r.materialNumber ?? '').toLowerCase().includes(q) ||
            (r.description ?? '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit).map((r) => ({
        id: r.id,
        materialGrade: r.materialGrade,
        materialNumber: r.materialNumber,
        description: r.description,
        isActive: r.isActive,
        activeSizeCount: 0,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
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

    async findById(id) {
      return store.find((r) => r.id === id) ?? null;
    },

    async findByNormalizedGrade(grade, excludeId) {
      const target = grade.trim().toLowerCase();
      return (
        store.find(
          (r) => r.materialGrade.trim().toLowerCase() === target && r.id !== excludeId,
        ) ?? null
      );
    },

    async findDetailsById(id): Promise<RawMaterialDetails | null> {
      const found = store.find((r) => r.id === id);
      if (!found) return null;
      return {
        id: found.id,
        materialGrade: found.materialGrade,
        materialNumber: found.materialNumber,
        description: found.description,
        isActive: found.isActive,
        createdAt: found.createdAt,
        updatedAt: found.updatedAt,
        sizes: [],
        suppliers: [],
      };
    },

    async create(input) {
      const rec = makeRecord({
        id: `33333333-3333-4333-8333-${String(store.length + 1).padStart(12, '0')}`,
        materialGrade: input.materialGrade,
        materialNumber: input.materialNumber,
        description: input.description,
        createdBy: input.createdBy,
        updatedBy: input.updatedBy,
      });
      store.push(rec);
      return rec;
    },

    async update(id, input) {
      const idx = store.findIndex((r) => r.id === id);
      if (idx === -1) return null;
      const prev = store[idx]!;
      const next: RawMaterialRecord = {
        ...prev,
        ...(input.materialGrade !== undefined ? { materialGrade: input.materialGrade } : {}),
        ...(input.materialNumber !== undefined ? { materialNumber: input.materialNumber } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedBy: input.updatedBy,
        updatedAt: new Date('2026-12-14T12:00:00Z'),
      };
      store[idx] = next;
      return next;
    },
  };
}

describe('Item Master Stage 2.1 — Raw Materials Service & Validation', () => {
  it('creates a raw material with trimmed fields and logs an audit entry inside the transaction', async () => {
    const repo = createFakeRepo();
    const auditEntries: unknown[] = [];
    const service = createRawMaterialsService({
      repo,
      auditService: {
        async record(entry) {
          auditEntries.push(entry);
          return {} as never;
        },
      },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    const created = await service.createRawMaterial(
      {
        materialGrade: '  EN1A  ',
        materialNumber: ' 1.0715 ',
        description: '  EN1A Bright Bar  ',
      },
      ACTOR,
    );

    assert.equal(created.materialGrade, 'EN1A');
    assert.equal(created.materialNumber, '1.0715');
    assert.equal(created.description, 'EN1A Bright Bar');
    assert.equal(auditEntries.length, 1);
  });

  it('rejects duplicate material grades case-insensitively with 409 Conflict', async () => {
    const repo = createFakeRepo([makeRecord({ materialGrade: 'EN1A' })]);
    const service = createRawMaterialsService({
      repo,
      auditService: { async record() { return {} as never; } },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    await assert.rejects(
      () => service.createRawMaterial({ materialGrade: '  en1a ' }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('lists raw materials with pagination and search across grade, number, and description', async () => {
    const repo = createFakeRepo([
      makeRecord({ id: '22222222-2222-4222-8222-222222222201', materialGrade: 'EN1A', materialNumber: '1.0715' }),
      makeRecord({
        id: '22222222-2222-4222-8222-222222222202',
        materialGrade: 'EN3B',
        materialNumber: '1.1151',
        description: 'Bright Bar Mild Steel',
      }),
    ]);
    const service = createRawMaterialsService({ repo });

    const page1 = await service.listRawMaterials({
      page: 1,
      limit: 1,
      sortBy: 'materialGrade',
      sortOrder: 'asc',
    });
    assert.equal(page1.items.length, 1);
    assert.equal(page1.meta.total, 2);
    assert.equal(page1.meta.totalPages, 2);

    const searchRes = await service.listRawMaterials({
      page: 1,
      limit: 25,
      search: '1.1151',
      sortBy: 'materialGrade',
      sortOrder: 'asc',
    });
    assert.equal(searchRes.items.length, 1);
    assert.equal(searchRes.items[0]?.materialGrade, 'EN3B');
  });

  it('returns 404 when getting or updating a missing raw material', async () => {
    const repo = createFakeRepo();
    const service = createRawMaterialsService({
      repo,
      auditService: { async record() { return {} as never; } },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    await assert.rejects(
      () => service.getRawMaterialById('99999999-9999-4999-8999-999999999999'),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    await assert.rejects(
      () =>
        service.updateRawMaterial(
          '99999999-9999-4999-8999-999999999999',
          { materialNumber: '1.0000' },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
  });

  it('supports partial updates without overwriting omitted fields and rejects duplicate grades on update', async () => {
    const id1 = '22222222-2222-4222-8222-222222222201';
    const id2 = '22222222-2222-4222-8222-222222222202';
    const repo = createFakeRepo([
      makeRecord({ id: id1, materialGrade: 'EN1A', materialNumber: '1.0715', description: 'Original Desc' }),
      makeRecord({ id: id2, materialGrade: 'EN3B', materialNumber: '1.1151', description: 'Other Desc' }),
    ]);
    const auditEntries: unknown[] = [];
    const service = createRawMaterialsService({
      repo,
      auditService: {
        async record(entry) {
          auditEntries.push(entry);
          return {} as never;
        },
      },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    const updated = await service.updateRawMaterial(id1, { materialNumber: '1.0715-REV' }, ACTOR);
    assert.equal(updated.materialGrade, 'EN1A');
    assert.equal(updated.materialNumber, '1.0715-REV');
    assert.equal(updated.description, 'Original Desc');
    assert.equal(auditEntries.length, 1);

    await assert.rejects(
      () => service.updateRawMaterial(id1, { materialGrade: 'en3b' }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('validates UUID params, empty grades, and query pagination with Zod', () => {
    assert.throws(() => rawMaterialIdParamValidation.params.parse({ id: 'not-a-uuid' }));
    assert.throws(() => createRawMaterialValidation.body.parse({ materialGrade: '   ' }));
    assert.throws(() => updateRawMaterialValidation.body.parse({}));

    const parsedQuery = listRawMaterialsValidation.query.parse({
      page: '2',
      limit: '10',
      isActive: 'true',
      search: ' EN1A ',
    });
    assert.equal(parsedQuery.page, 2);
    assert.equal(parsedQuery.limit, 10);
    assert.equal(parsedQuery.isActive, true);
    assert.equal(parsedQuery.search, 'EN1A');
  });
});
