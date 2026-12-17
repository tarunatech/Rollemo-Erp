import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { ApiError } from '../utils/ApiError.js';
import type { RawMaterialRecord } from '../modules/item-master/raw-materials/rawMaterials.repository.js';
import type { RawMaterialSizeRecord } from '../modules/item-master/raw-materials/rawMaterialSizes.repository.js';
import type {
  PartRecord,
  PartsRepositoryContract,
} from '../modules/item-master/parts/parts.repository.js';
import { createPartsService } from '../modules/item-master/parts/parts.service.js';
import { createPartsController } from '../modules/item-master/parts/parts.controller.js';
import { createPartRoutes } from '../modules/item-master/parts/parts.routes.js';
import {
  createPartValidation,
  listPartsValidation,
  updatePartValidation,
} from '../modules/item-master/parts/parts.validation.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'test-agent',
};

const MAT_EN3B = '22222222-2222-4222-8222-222222222201';
const MAT_EN1A = '22222222-2222-4222-8222-222222222202';
const MAT_INACTIVE = '22222222-2222-4222-8222-222222222203';

const SIZE_EN3B_25 = '33333333-3333-4333-8333-333333333301';
const SIZE_EN1A_23 = '33333333-3333-4333-8333-333333333302';
const SIZE_EN3B_INACTIVE = '33333333-3333-4333-8333-333333333303';

function makeMaterial(overrides: Partial<RawMaterialRecord> = {}): RawMaterialRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: MAT_EN3B,
    materialGrade: 'EN3B',
    materialNumber: '1.1151',
    description: 'EN3B Bright Bar',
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
    id: SIZE_EN3B_25,
    rawMaterialId: MAT_EN3B,
    sizeLabel: 'Ø25.00',
    normalizedSize: 'Ø25.00',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePart(overrides: Partial<PartRecord> = {}): PartRecord {
  const now = new Date('2026-12-14T10:00:00Z');
  return {
    id: '44444444-4444-4444-8444-444444444401',
    serialNumber: '1',
    partNumber: 'THM0043181',
    drawingRevision: '02',
    drawingRevisionDate: '2016-11-07',
    codeNumber: '232',
    partDescription: 'AEGIS B15 SW MECH INPUT SHAFT',
    rawMaterialId: MAT_EN3B,
    rawMaterialSizeId: SIZE_EN3B_25,
    weightPerPieceKg: '0.3560',
    isActive: true,
    createdBy: ACTOR.userId,
    updatedBy: ACTOR.userId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const MATERIALS = [
  makeMaterial({ id: MAT_EN3B, materialGrade: 'EN3B', materialNumber: '1.1151', isActive: true }),
  makeMaterial({ id: MAT_EN1A, materialGrade: 'EN1A', materialNumber: '1.0715', isActive: true }),
  makeMaterial({ id: MAT_INACTIVE, materialGrade: 'OLD_MAT', materialNumber: '0.0000', isActive: false }),
];

const SIZES = [
  makeSize({ id: SIZE_EN3B_25, rawMaterialId: MAT_EN3B, sizeLabel: 'Ø25.00', isActive: true }),
  makeSize({ id: SIZE_EN1A_23, rawMaterialId: MAT_EN1A, sizeLabel: 'Ø23.00', isActive: true }),
  makeSize({ id: SIZE_EN3B_INACTIVE, rawMaterialId: MAT_EN3B, sizeLabel: 'Ø99.00', isActive: false }),
];

function createFakePartsRepo(initial: PartRecord[] = []): PartsRepositoryContract {
  const store = [...initial];

  function toSummary(p: PartRecord) {
    const mat = MATERIALS.find((m) => m.id === p.rawMaterialId)!;
    const size = SIZES.find((s) => s.id === p.rawMaterialSizeId)!;
    return {
      id: p.id,
      serialNumber: p.serialNumber,
      partNumber: p.partNumber,
      drawingRevision: p.drawingRevision,
      drawingRevisionDate: p.drawingRevisionDate,
      codeNumber: p.codeNumber,
      partDescription: p.partDescription,
      weightPerPieceKg: p.weightPerPieceKg,
      isActive: p.isActive,
      rawMaterial: {
        id: mat.id,
        materialGrade: mat.materialGrade,
        materialNumber: mat.materialNumber,
        isActive: mat.isActive,
      },
      rawMaterialSize: {
        id: size.id,
        sizeLabel: size.sizeLabel,
        isActive: size.isActive,
      },
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  return {
    async list(filters) {
      const filtered = store.filter((p) => {
        if (filters.isActive !== undefined && p.isActive !== filters.isActive) return false;
        if (
          filters.partNumber &&
          !p.partNumber.toLowerCase().includes(filters.partNumber.toLowerCase())
        ) {
          return false;
        }
        if (filters.drawingRevision && p.drawingRevision !== filters.drawingRevision) return false;
        if (filters.rawMaterialId && p.rawMaterialId !== filters.rawMaterialId) return false;
        if (filters.rawMaterialSizeId && p.rawMaterialSizeId !== filters.rawMaterialSizeId) {
          return false;
        }
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const mat = MATERIALS.find((m) => m.id === p.rawMaterialId);
          const hit =
            p.partNumber.toLowerCase().includes(q) ||
            (p.codeNumber ?? '').toLowerCase().includes(q) ||
            p.partDescription.toLowerCase().includes(q) ||
            (mat?.materialGrade ?? '').toLowerCase().includes(q) ||
            (mat?.materialNumber ?? '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });

      filtered.sort((a, b) => a.partNumber.localeCompare(b.partNumber));
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit).map(toSummary);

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
      return store.find((p) => p.id === id) ?? null;
    },

    async findDetailsById(id) {
      const found = store.find((p) => p.id === id);
      return found ? toSummary(found) : null;
    },

    async findByNormalizedPartNumber(partNumber, excludeId) {
      const target = partNumber.trim().toLowerCase();
      return (
        store.find(
          (p) => p.partNumber.trim().toLowerCase() === target && p.id !== excludeId,
        ) ?? null
      );
    },

    async create(input) {
      const rec = makePart({
        id: `55555555-5555-4555-8555-${String(store.length + 1).padStart(12, '0')}`,
        serialNumber: input.serialNumber,
        partNumber: input.partNumber,
        drawingRevision: input.drawingRevision,
        drawingRevisionDate: input.drawingRevisionDate,
        codeNumber: input.codeNumber,
        partDescription: input.partDescription,
        rawMaterialId: input.rawMaterialId,
        rawMaterialSizeId: input.rawMaterialSizeId,
        weightPerPieceKg: input.weightPerPieceKg,
        createdBy: input.createdBy,
        updatedBy: input.updatedBy,
      });
      store.push(rec);
      return rec;
    },

    async update(id, input) {
      const idx = store.findIndex((p) => p.id === id);
      if (idx === -1) return null;
      const prev = store[idx]!;
      const next: PartRecord = {
        ...prev,
        ...(input.serialNumber !== undefined ? { serialNumber: input.serialNumber } : {}),
        ...(input.partNumber !== undefined ? { partNumber: input.partNumber } : {}),
        ...(input.drawingRevision !== undefined ? { drawingRevision: input.drawingRevision } : {}),
        ...(input.drawingRevisionDate !== undefined
          ? { drawingRevisionDate: input.drawingRevisionDate }
          : {}),
        ...(input.codeNumber !== undefined ? { codeNumber: input.codeNumber } : {}),
        ...(input.partDescription !== undefined ? { partDescription: input.partDescription } : {}),
        ...(input.rawMaterialId !== undefined ? { rawMaterialId: input.rawMaterialId } : {}),
        ...(input.rawMaterialSizeId !== undefined
          ? { rawMaterialSizeId: input.rawMaterialSizeId }
          : {}),
        ...(input.weightPerPieceKg !== undefined
          ? { weightPerPieceKg: input.weightPerPieceKg }
          : {}),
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
  partRepo: PartsRepositoryContract,
  auditEntries: Array<{ action: string }> = [],
) {
  return createPartsService({
    partRepo,
    materialRepo: {
      async findById(id) {
        return MATERIALS.find((m) => m.id === id) ?? null;
      },
    },
    sizeRepo: {
      async findByIdAndMaterialId(sizeId, materialId) {
        return SIZES.find((s) => s.id === sizeId && s.rawMaterialId === materialId) ?? null;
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

describe('Item Master Stage 2.4 — Part Master Management', () => {
  it('creates a part preserving leading zeroes in partNumber & drawingRevision and exact decimal weight', async () => {
    const repo = createFakePartsRepo();
    const auditEntries: Array<{ action: string }> = [];
    const service = buildService(repo, auditEntries);

    const created = await service.createPart(
      {
        serialNumber: '1',
        partNumber: '0043181',
        drawingRevision: '02',
        drawingRevisionDate: '2016-11-07',
        codeNumber: '232',
        partDescription: 'AEGIS B15 SW MECH INPUT SHAFT',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        weightPerPieceKg: '0.3560',
      },
      ACTOR,
    );

    assert.equal(created.partNumber, '0043181');
    assert.equal(created.drawingRevision, '02');
    assert.equal(created.drawingRevisionDate, '2016-11-07');
    assert.equal(created.weightPerPieceKg, '0.3560');
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0]?.action, 'CREATE');
  });

  it('rejects duplicate part numbers, invalid/inactive materials, cross-material sizes, and inactive sizes', async () => {
    const repo = createFakePartsRepo([makePart({ partNumber: 'THM0043181' })]);
    const service = buildService(repo);

    // Duplicate part number (case-insensitive)
    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: ' thm0043181 ',
            partDescription: 'DUP',
            rawMaterialId: MAT_EN3B,
            rawMaterialSizeId: SIZE_EN3B_25,
            weightPerPieceKg: '0.356',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Nonexistent material
    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: 'NEW001',
            partDescription: 'Part',
            rawMaterialId: '99999999-9999-4999-8999-999999999999',
            rawMaterialSizeId: SIZE_EN3B_25,
            weightPerPieceKg: '0.356',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    // Inactive material
    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: 'NEW002',
            partDescription: 'Part',
            rawMaterialId: MAT_INACTIVE,
            rawMaterialSizeId: SIZE_EN3B_25,
            weightPerPieceKg: '0.356',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Cross-material size
    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: 'NEW003',
            partDescription: 'Part',
            rawMaterialId: MAT_EN3B,
            rawMaterialSizeId: SIZE_EN1A_23,
            weightPerPieceKg: '0.356',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Inactive size
    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: 'NEW004',
            partDescription: 'Part',
            rawMaterialId: MAT_EN3B,
            rawMaterialSizeId: SIZE_EN3B_INACTIVE,
            weightPerPieceKg: '0.356',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it('lists parts with pagination, search, material/size/active filters, and returns part detail or 404', async () => {
    const part1Id = '44444444-4444-4444-8444-444444444401';
    const part2Id = '44444444-4444-4444-8444-444444444402';
    const repo = createFakePartsRepo([
      makePart({
        id: part1Id,
        partNumber: 'THM0043181',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        isActive: true,
      }),
      makePart({
        id: part2Id,
        partNumber: 'THM0043174',
        codeNumber: '229',
        partDescription: 'AEGIS B15 SW MECH DRIVE SHAFT',
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: SIZE_EN1A_23,
        isActive: false,
      }),
    ]);
    const service = buildService(repo);

    const activeList = await service.listParts({
      page: 1,
      limit: 25,
      isActive: true,
      sortBy: 'partNumber',
      sortOrder: 'asc',
    });
    assert.equal(activeList.items.length, 1);
    assert.equal(activeList.items[0]?.rawMaterial?.materialGrade, 'EN3B');
    assert.equal(activeList.items[0]?.rawMaterialSize?.sizeLabel, 'Ø25.00');

    const searchByMat = await service.listParts({
      page: 1,
      limit: 25,
      search: 'EN1A',
      isActive: undefined,
      sortBy: 'partNumber',
      sortOrder: 'asc',
    });
    assert.equal(searchByMat.items.length, 1);
    assert.equal(searchByMat.items[0]?.partNumber, 'THM0043174');

    const detail = await service.getPartById(part1Id);
    assert.equal(detail.partNumber, 'THM0043181');
    assert.equal(detail.rawMaterial?.materialNumber, '1.1151');

    await assert.rejects(
      () => service.getPartById('99999999-9999-4999-8999-999999999999'),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
  });

  it('supports partial updates, validates material-size pairs on material change, and performs soft deactivation', async () => {
    const part1Id = '44444444-4444-4444-8444-444444444401';
    const part2Id = '44444444-4444-4444-8444-444444444402';
    const repo = createFakePartsRepo([
      makePart({ id: part1Id, partNumber: 'THM0043181', rawMaterialId: MAT_EN3B, rawMaterialSizeId: SIZE_EN3B_25 }),
      makePart({ id: part2Id, partNumber: '6201255000', rawMaterialId: MAT_EN1A, rawMaterialSizeId: SIZE_EN1A_23 }),
    ]);
    const auditEntries: Array<{ action: string }> = [];
    const service = buildService(repo, auditEntries);

    // Material change without matching size -> 400
    await assert.rejects(
      () => service.updatePart(part1Id, { rawMaterialId: MAT_EN1A }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Material change WITH valid matching size -> succeeds
    const updatedMat = await service.updatePart(
      part1Id,
      {
        rawMaterialId: MAT_EN1A,
        rawMaterialSizeId: SIZE_EN1A_23,
        drawingRevision: '03',
        weightPerPieceKg: '0.4100',
      },
      ACTOR,
    );
    assert.equal(updatedMat.rawMaterialId, MAT_EN1A);
    assert.equal(updatedMat.rawMaterialSizeId, SIZE_EN1A_23);
    assert.equal(updatedMat.drawingRevision, '03');
    assert.equal(updatedMat.weightPerPieceKg, '0.4100');
    assert.equal(auditEntries.at(-1)?.action, 'UPDATE');

    // Duplicate part number on update -> 409
    await assert.rejects(
      () => service.updatePart(part1Id, { partNumber: '6201255000' }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Soft deactivation -> STATUS_CHANGE
    const deactivated = await service.updatePart(part1Id, { isActive: false }, ACTOR);
    assert.equal(deactivated.isActive, false);
    assert.equal(auditEntries.at(-1)?.action, 'STATUS_CHANGE');
  });

  it('rolls back transaction if audit logging fails', async () => {
    const repo = createFakePartsRepo();
    const committed: PartRecord[] = [];
    const service = createPartsService({
      partRepo: repo,
      materialRepo: { async findById() { return makeMaterial(); } },
      sizeRepo: { async findByIdAndMaterialId() { return makeSize(); } },
      auditService: {
        async record() {
          throw new Error('Simulated audit failure');
        },
      },
      runInTransaction: async <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => {
        const res = await fn({} as DatabaseTransaction);
        committed.push(res as PartRecord);
        return res;
      },
    });

    await assert.rejects(
      () =>
        service.createPart(
          {
            partNumber: 'THM999',
            partDescription: 'Rollback Test',
            rawMaterialId: MAT_EN3B,
            rawMaterialSizeId: SIZE_EN3B_25,
            weightPerPieceKg: '0.500',
          },
          ACTOR,
        ),
      /Simulated audit failure/,
    );
    assert.equal(committed.length, 0);
  });

  it('validates dates, positive weights, strict client audit-field rejection, and unauthenticated route access', async () => {
    // Reject invalid calendar date
    assert.throws(() =>
      createPartValidation.body.parse({
        partNumber: 'P-1',
        partDescription: 'Desc',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        weightPerPieceKg: '0.356',
        drawingRevisionDate: '2026-02-30',
      }),
    );

    // Reject zero or negative weight
    assert.throws(() =>
      createPartValidation.body.parse({
        partNumber: 'P-1',
        partDescription: 'Desc',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        weightPerPieceKg: '0',
      }),
    );
    assert.throws(() =>
      createPartValidation.body.parse({
        partNumber: 'P-1',
        partDescription: 'Desc',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        weightPerPieceKg: '-1.5',
      }),
    );

    // Reject client-supplied audit fields (.strict())
    assert.throws(() =>
      createPartValidation.body.parse({
        partNumber: 'P-1',
        partDescription: 'Desc',
        rawMaterialId: MAT_EN3B,
        rawMaterialSizeId: SIZE_EN3B_25,
        weightPerPieceKg: '0.356',
        createdBy: ACTOR.userId,
      }),
    );
    assert.throws(() =>
      updatePartValidation.body.parse({
        updatedBy: ACTOR.userId,
      }),
    );

    const parsedList = listPartsValidation.query.parse({});
    assert.equal(parsedList.isActive, true);
    assert.equal(parsedList.page, 1);

    const app = express();
    app.use(express.json());
    const router = createPartRoutes(createPartsController(buildService(createFakePartsRepo())));
    app.use('/api/v1/item-master/parts', router);
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/item-master/parts`);
      assert.equal(res.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
