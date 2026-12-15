import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { ApiError } from '../utils/ApiError.js';
import type { RawMaterialRecord } from '../modules/item-master/raw-materials/rawMaterials.repository.js';
import { createRawMaterialRoutes } from '../modules/item-master/raw-materials/rawMaterials.routes.js';
import { createRawMaterialsController } from '../modules/item-master/raw-materials/rawMaterials.controller.js';
import type { RawMaterialSizeRecord } from '../modules/item-master/raw-materials/rawMaterialSizes.repository.js';
import { createRawMaterialSizesController } from '../modules/item-master/raw-materials/rawMaterialSizes.controller.js';
import type {
  RawMaterialSupplierRecord,
  RawMaterialSuppliersRepositoryContract,
  RawMaterialSupplierVendorProjection,
} from '../modules/item-master/raw-materials/rawMaterialSuppliers.repository.js';
import { createRawMaterialSuppliersService } from '../modules/item-master/raw-materials/rawMaterialSuppliers.service.js';
import { createRawMaterialSuppliersController } from '../modules/item-master/raw-materials/rawMaterialSuppliers.controller.js';
import {
  createRawMaterialSupplierValidation,
  listRawMaterialSuppliersValidation,
  updateRawMaterialSupplierValidation,
} from '../modules/item-master/raw-materials/rawMaterialSuppliers.validation.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'test-agent',
};

const MAT_EN1A = '22222222-2222-4222-8222-222222222201';
const MAT_EN3B = '22222222-2222-4222-8222-222222222202';
const SIZE_10 = '33333333-3333-4333-8333-333333333301';
const SIZE_12 = '33333333-3333-4333-8333-333333333302';
const SIZE_OTHER_MAT = '33333333-3333-4333-8333-333333333303';
const VENDOR_ACTIVE = '44444444-4444-4444-8444-444444444401';
const VENDOR_ACTIVE_2 = '44444444-4444-4444-8444-444444444402';
const VENDOR_INACTIVE = '44444444-4444-4444-8444-444444444403';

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
    id: SIZE_10,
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

function makeVendor(
  overrides: Partial<RawMaterialSupplierVendorProjection> = {},
): RawMaterialSupplierVendorProjection {
  return {
    id: VENDOR_ACTIVE,
    vendorCode: 'VND-00001',
    displayName: 'Chaand International',
    legalName: 'Chaand International Pvt. Ltd.',
    gstin: '27AMYPS5707J1Z5',
    status: 'ACTIVE',
    ...overrides,
  };
}

function makeSupplierLink(
  overrides: Partial<RawMaterialSupplierRecord> = {},
): RawMaterialSupplierRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: '55555555-5555-4555-8555-555555555501',
    rawMaterialId: MAT_EN1A,
    rawMaterialSizeId: null,
    vendorId: VENDOR_ACTIVE,
    rawSupplierText: null,
    matchStatus: 'VERIFIED',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createFakeSuppliersRepo(
  initialLinks: RawMaterialSupplierRecord[] = [],
  vendorsList: RawMaterialSupplierVendorProjection[] = [
    makeVendor({ id: VENDOR_ACTIVE }),
    makeVendor({ id: VENDOR_ACTIVE_2, vendorCode: 'VND-00002', displayName: 'Success Heat Treatment' }),
    makeVendor({ id: VENDOR_INACTIVE, vendorCode: 'VND-00003', displayName: 'Inactive Vendor', status: 'INACTIVE' }),
  ],
  sizesList: RawMaterialSizeRecord[] = [
    makeSize({ id: SIZE_10, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø10.00' }),
    makeSize({ id: SIZE_12, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø12.00' }),
    makeSize({ id: SIZE_OTHER_MAT, rawMaterialId: MAT_EN3B, sizeLabel: 'Ø20.00' }),
  ],
): RawMaterialSuppliersRepositoryContract {
  const store = [...initialLinks];

  return {
    async listByMaterialId(rawMaterialId, filters) {
      const filtered = store.filter((link) => {
        if (link.rawMaterialId !== rawMaterialId) return false;
        if (filters.isActive !== undefined && link.isActive !== filters.isActive) return false;
        if (filters.vendorId && link.vendorId !== filters.vendorId) return false;
        if (filters.sizeId && link.rawMaterialSizeId !== filters.sizeId) return false;
        if (!filters.sizeId && filters.scope === 'MATERIAL_ONLY' && link.rawMaterialSizeId !== null) {
          return false;
        }
        if (!filters.sizeId && filters.scope === 'SIZE_SPECIFIC' && link.rawMaterialSizeId === null) {
          return false;
        }
        if (filters.matchStatus && link.matchStatus !== filters.matchStatus) return false;
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const vendor = vendorsList.find((v) => v.id === link.vendorId);
          const hit =
            (link.rawSupplierText ?? '').toLowerCase().includes(q) ||
            (vendor?.displayName ?? '').toLowerCase().includes(q) ||
            (vendor?.legalName ?? '').toLowerCase().includes(q) ||
            (vendor?.vendorCode ?? '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });

      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit).map((link) => {
        const vendor = link.vendorId ? vendorsList.find((v) => v.id === link.vendorId) ?? null : null;
        const size = link.rawMaterialSizeId
          ? sizesList.find((s) => s.id === link.rawMaterialSizeId) ?? null
          : null;
        return {
          id: link.id,
          rawMaterialId: link.rawMaterialId,
          rawMaterialSizeId: link.rawMaterialSizeId,
          sizeLabel: size?.sizeLabel ?? null,
          matchStatus: link.matchStatus,
          rawSupplierText: link.rawSupplierText,
          isActive: link.isActive,
          vendor,
          createdAt: link.createdAt,
          updatedAt: link.updatedAt,
        };
      });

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

    async findByIdAndMaterialId(supplierId, rawMaterialId) {
      return (
        store.find((l) => l.id === supplierId && l.rawMaterialId === rawMaterialId) ?? null
      );
    },

    async findVendorSummaryById(vendorId) {
      return vendorsList.find((v) => v.id === vendorId) ?? null;
    },

    async findActiveDuplicate(params) {
      return (
        store.find((l) => {
          if (!l.isActive) return false;
          if (l.rawMaterialId !== params.rawMaterialId) return false;
          if (l.rawMaterialSizeId !== params.rawMaterialSizeId) return false;
          if (params.excludeId && l.id === params.excludeId) return false;
          if (params.vendorId) return l.vendorId === params.vendorId;
          if (params.rawSupplierText) {
            return (
              l.vendorId === null &&
              (l.rawSupplierText ?? '').trim().toLowerCase() ===
                params.rawSupplierText.trim().toLowerCase()
            );
          }
          return false;
        }) ?? null
      );
    },

    async create(input) {
      const rec = makeSupplierLink({
        id: `66666666-6666-4666-8666-${String(store.length + 1).padStart(12, '0')}`,
        rawMaterialId: input.rawMaterialId,
        rawMaterialSizeId: input.rawMaterialSizeId,
        vendorId: input.vendorId,
        rawSupplierText: input.rawSupplierText,
        matchStatus: input.matchStatus,
        createdBy: input.createdBy,
        updatedBy: input.updatedBy,
      });
      store.push(rec);
      return rec;
    },

    async update(supplierId, rawMaterialId, input) {
      const idx = store.findIndex(
        (l) => l.id === supplierId && l.rawMaterialId === rawMaterialId,
      );
      if (idx === -1) return null;
      const prev = store[idx]!;
      const next: RawMaterialSupplierRecord = {
        ...prev,
        ...(input.rawMaterialSizeId !== undefined
          ? { rawMaterialSizeId: input.rawMaterialSizeId }
          : {}),
        ...(input.vendorId !== undefined ? { vendorId: input.vendorId } : {}),
        ...(input.rawSupplierText !== undefined
          ? { rawSupplierText: input.rawSupplierText }
          : {}),
        ...(input.matchStatus !== undefined ? { matchStatus: input.matchStatus } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: input.updatedBy,
        updatedAt: new Date('2026-12-14T12:00:00Z'),
      };
      store[idx] = next;
      return next;
    },
  };
}

function buildService(
  supplierRepo: RawMaterialSuppliersRepositoryContract,
  auditEntries: Array<{ action: string }> = [],
) {
  const materials = [
    makeMaterial({ id: MAT_EN1A, materialGrade: 'EN1A' }),
    makeMaterial({ id: MAT_EN3B, materialGrade: 'EN3B' }),
  ];
  const sizes = [
    makeSize({ id: SIZE_10, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø10.00' }),
    makeSize({ id: SIZE_12, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø12.00' }),
    makeSize({ id: SIZE_OTHER_MAT, rawMaterialId: MAT_EN3B, sizeLabel: 'Ø20.00' }),
  ];

  return createRawMaterialSuppliersService({
    supplierRepo,
    materialRepo: {
      async findById(id) {
        return materials.find((m) => m.id === id) ?? null;
      },
    },
    sizeRepo: {
      async findByIdAndMaterialId(sizeId, materialId) {
        return sizes.find((s) => s.id === sizeId && s.rawMaterialId === materialId) ?? null;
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
}

describe('Item Master Stage 2.3 — Raw Material Supplier Associations', () => {
  it('creates material-level, size-specific, verified-vendor, and NEEDS_REVIEW text associations while allowing same vendor on multiple sizes', async () => {
    const repo = createFakeSuppliersRepo();
    const auditEntries: Array<{ action: string }> = [];
    const service = buildService(repo, auditEntries);

    const matLevel = await service.createSupplierAssociation(
      MAT_EN1A,
      { vendorId: VENDOR_ACTIVE, rawSupplierText: 'Chaand International, Mumbai' },
      ACTOR,
    );
    assert.equal(matLevel.matchStatus, 'VERIFIED');
    assert.equal(matLevel.rawMaterialSizeId, null);
    assert.equal(matLevel.rawSupplierText, 'Chaand International, Mumbai');

    const sizeLevel = await service.createSupplierAssociation(
      MAT_EN1A,
      { vendorId: VENDOR_ACTIVE, sizeId: SIZE_10 },
      ACTOR,
    );
    assert.equal(sizeLevel.rawMaterialSizeId, SIZE_10);
    assert.equal(sizeLevel.matchStatus, 'VERIFIED');

    const size12Level = await service.createSupplierAssociation(
      MAT_EN1A,
      { vendorId: VENDOR_ACTIVE, sizeId: SIZE_12 },
      ACTOR,
    );
    assert.equal(size12Level.rawMaterialSizeId, SIZE_12);

    const unmatched = await service.createSupplierAssociation(
      MAT_EN1A,
      { rawSupplierText: 'D H BARS & WIRES PRIVATE LIMITED' },
      ACTOR,
    );
    assert.equal(unmatched.matchStatus, 'NEEDS_REVIEW');
    assert.equal(unmatched.vendorId, null);
    assert.equal(auditEntries.length, 4);
  });

  it('rejects invalid vendor, inactive vendor, invalid material, cross-material size, VERIFIED without vendor, and exact-scope duplicates', async () => {
    const repo = createFakeSuppliersRepo([
      makeSupplierLink({ rawMaterialId: MAT_EN1A, rawMaterialSizeId: null, vendorId: VENDOR_ACTIVE }),
    ]);
    const service = buildService(repo);

    await assert.rejects(
      () =>
        service.createSupplierAssociation(
          MAT_EN1A,
          { vendorId: '99999999-9999-4999-8999-999999999999' },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    await assert.rejects(
      () => service.createSupplierAssociation(MAT_EN1A, { vendorId: VENDOR_INACTIVE }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        service.createSupplierAssociation(
          '99999999-9999-4999-8999-999999999999',
          { vendorId: VENDOR_ACTIVE },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    await assert.rejects(
      () =>
        service.createSupplierAssociation(
          MAT_EN1A,
          { vendorId: VENDOR_ACTIVE, sizeId: SIZE_OTHER_MAT },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    await assert.rejects(
      () =>
        service.createSupplierAssociation(
          MAT_EN1A,
          { rawSupplierText: 'Some Supplier', matchStatus: 'VERIFIED' },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    await assert.rejects(
      () => service.createSupplierAssociation(MAT_EN1A, { vendorId: VENDOR_ACTIVE }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('lists suppliers with pagination, search, scope (material-only vs size-specific), matchStatus, and active filters', async () => {
    const repo = createFakeSuppliersRepo([
      makeSupplierLink({
        id: '55555555-5555-4555-8555-555555555501',
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: null,
        vendorId: VENDOR_ACTIVE,
        matchStatus: 'VERIFIED',
        isActive: true,
      }),
      makeSupplierLink({
        id: '55555555-5555-4555-8555-555555555502',
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: SIZE_10,
        vendorId: null,
        rawSupplierText: 'Success Heat Treatment',
        matchStatus: 'NEEDS_REVIEW',
        isActive: true,
      }),
      makeSupplierLink({
        id: '55555555-5555-4555-8555-555555555503',
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: SIZE_12,
        vendorId: VENDOR_ACTIVE_2,
        matchStatus: 'VERIFIED',
        isActive: false,
      }),
    ]);
    const service = buildService(repo);

    const activeMatOnly = await service.listSuppliers(MAT_EN1A, {
      page: 1,
      limit: 25,
      scope: 'MATERIAL_ONLY',
      isActive: true,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    assert.equal(activeMatOnly.items.length, 1);
    assert.equal(activeMatOnly.items[0]?.vendor?.displayName, 'Chaand International');

    const sizeSpecificNeedsReview = await service.listSuppliers(MAT_EN1A, {
      page: 1,
      limit: 25,
      scope: 'SIZE_SPECIFIC',
      matchStatus: 'NEEDS_REVIEW',
      isActive: true,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    assert.equal(sizeSpecificNeedsReview.items.length, 1);
    assert.equal(sizeSpecificNeedsReview.items[0]?.sizeLabel, 'Ø10.00');

    const inactiveOnly = await service.listSuppliers(MAT_EN1A, {
      page: 1,
      limit: 25,
      scope: 'ALL',
      isActive: false,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    assert.equal(inactiveOnly.items.length, 1);
    assert.equal(inactiveOnly.items[0]?.isActive, false);
  });

  it('updates association, reassigns vendor/size, performs soft deactivation, and rejects cross-material access', async () => {
    const linkId = '55555555-5555-4555-8555-555555555501';
    const otherMatLink = '55555555-5555-4555-8555-555555555599';
    const repo = createFakeSuppliersRepo([
      makeSupplierLink({
        id: linkId,
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: null,
        vendorId: null,
        rawSupplierText: 'Chaand International',
        matchStatus: 'NEEDS_REVIEW',
      }),
      makeSupplierLink({
        id: otherMatLink,
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_OTHER_MAT,
        vendorId: VENDOR_ACTIVE,
        matchStatus: 'VERIFIED',
      }),
    ]);
    const auditEntries: Array<{ action: string }> = [];
    const service = buildService(repo, auditEntries);

    const verified = await service.updateSupplierAssociation(
      MAT_EN1A,
      linkId,
      { vendorId: VENDOR_ACTIVE, sizeId: SIZE_10, matchStatus: 'VERIFIED' },
      ACTOR,
    );
    assert.equal(verified.vendorId, VENDOR_ACTIVE);
    assert.equal(verified.rawMaterialSizeId, SIZE_10);
    assert.equal(verified.matchStatus, 'VERIFIED');
    assert.equal(verified.rawSupplierText, 'Chaand International');
    assert.equal(auditEntries.at(-1)?.action, 'UPDATE');

    const deactivated = await service.updateSupplierAssociation(
      MAT_EN1A,
      linkId,
      { isActive: false },
      ACTOR,
    );
    assert.equal(deactivated.isActive, false);
    assert.equal(auditEntries.at(-1)?.action, 'STATUS_CHANGE');

    await assert.rejects(
      () =>
        service.updateSupplierAssociation(
          MAT_EN1A,
          otherMatLink,
          { isActive: false },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
  });

  it('rolls back transaction if audit logging fails', async () => {
    const repo = createFakeSuppliersRepo();
    const committed: RawMaterialSupplierRecord[] = [];
    const service = createRawMaterialSuppliersService({
      supplierRepo: repo,
      materialRepo: { async findById() { return makeMaterial(); } },
      sizeRepo: { async findByIdAndMaterialId() { return makeSize(); } },
      auditService: {
        async record() {
          throw new Error('Simulated audit failure');
        },
      },
      runInTransaction: async <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => {
        const res = await fn({} as DatabaseTransaction);
        committed.push(res as RawMaterialSupplierRecord);
        return res;
      },
    });

    await assert.rejects(
      () =>
        service.createSupplierAssociation(
          MAT_EN1A,
          { rawSupplierText: 'Test Supplier' },
          ACTOR,
        ),
      /Simulated audit failure/,
    );
    assert.equal(committed.length, 0);
  });

  it('validates Zod schemas and rejects unauthenticated requests on supplier routes', async () => {
    assert.throws(() =>
      createRawMaterialSupplierValidation.body.parse({}),
    );
    assert.throws(() =>
      createRawMaterialSupplierValidation.body.parse({
        rawSupplierText: 'ABC',
        matchStatus: 'VERIFIED',
      }),
    );
    assert.throws(() =>
      updateRawMaterialSupplierValidation.body.parse({}),
    );
    const parsedQuery = listRawMaterialSuppliersValidation.query.parse({});
    assert.equal(parsedQuery.isActive, true);
    assert.equal(parsedQuery.scope, 'ALL');

    const app = express();
    app.use(express.json());
    const router = createRawMaterialRoutes(
      createRawMaterialsController(),
      createRawMaterialSizesController(),
      createRawMaterialSuppliersController(buildService(createFakeSuppliersRepo())),
    );
    app.use('/api/v1/item-master/raw-materials', router);
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const res = await fetch(
        `http://127.0.0.1:${port}/api/v1/item-master/raw-materials/${MAT_EN1A}/suppliers`,
      );
      assert.equal(res.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
