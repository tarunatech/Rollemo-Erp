import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { authConfig } from '../config/auth.config.js';
import type { DatabaseTransaction } from '../database/index.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import { escapeLikePattern } from '../modules/item-master/itemMaster.utils.js';
import { createRawMaterialRoutes } from '../modules/item-master/raw-materials/rawMaterials.routes.js';
import { createRawMaterialsController } from '../modules/item-master/raw-materials/rawMaterials.controller.js';
import { createRawMaterialsService } from '../modules/item-master/raw-materials/rawMaterials.service.js';
import { createRawMaterialSizesController } from '../modules/item-master/raw-materials/rawMaterialSizes.controller.js';
import { createRawMaterialSizesService } from '../modules/item-master/raw-materials/rawMaterialSizes.service.js';
import { createRawMaterialSuppliersController } from '../modules/item-master/raw-materials/rawMaterialSuppliers.controller.js';
import { createRawMaterialSuppliersService } from '../modules/item-master/raw-materials/rawMaterialSuppliers.service.js';
import { createPartRoutes } from '../modules/item-master/parts/parts.routes.js';
import { createPartsController } from '../modules/item-master/parts/parts.controller.js';
import { createPartsService } from '../modules/item-master/parts/parts.service.js';
import type { RawMaterialRecord } from '../modules/item-master/raw-materials/rawMaterials.repository.js';
import type { RawMaterialSizeRecord } from '../modules/item-master/raw-materials/rawMaterialSizes.repository.js';
import type { PartRecord } from '../modules/item-master/parts/parts.repository.js';
import { createRawMaterialValidation } from '../modules/item-master/raw-materials/rawMaterials.validation.js';
import { createRawMaterialSizesValidation } from '../modules/item-master/raw-materials/rawMaterialSizes.validation.js';
import { createRawMaterialSupplierValidation } from '../modules/item-master/raw-materials/rawMaterialSuppliers.validation.js';
import { ApiError } from '../utils/ApiError.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'integration-test',
};

describe('Item Master Stage 2.5 — Integration, Security & Hardening', () => {
  it('escapes SQL LIKE wildcard characters safely', () => {
    assert.equal(escapeLikePattern('EN1A_100%\\test'), 'EN1A\\_100\\%\\\\test');
  });

  it('rejects client-supplied audit fields across raw materials, sizes, and suppliers', () => {
    assert.throws(() =>
      createRawMaterialValidation.body.parse({
        materialGrade: 'EN1A',
        createdBy: ACTOR.userId,
      }),
    );
    assert.throws(() =>
      createRawMaterialSizesValidation.body.parse({
        sizes: [{ sizeLabel: 'Ø10.00', createdBy: ACTOR.userId }],
      }),
    );
    assert.throws(() =>
      createRawMaterialSupplierValidation.body.parse({
        rawSupplierText: 'Chaand International',
        updatedBy: ACTOR.userId,
      }),
    );
  });

  it('enforces end-to-end deactivation protection across Material -> Size -> Part and allows reactivation', async () => {
    const materials: RawMaterialRecord[] = [];
    const sizes: RawMaterialSizeRecord[] = [];
    const partsStore: PartRecord[] = [];
    const auditLogs: Array<{ entityType: string; action: string }> = [];

    const auditStub = {
      async record(entry: { entityType: string; action: string }) {
        auditLogs.push({ entityType: entry.entityType, action: entry.action });
        return {} as never;
      },
    };
    const runTx = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>) =>
      fn({} as DatabaseTransaction);

    const materialRepo = {
      async list() {
        return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
      },
      async findById(id: string) {
        return materials.find((m) => m.id === id) ?? null;
      },
      async findByIdForUpdate(id: string) {
        return materials.find((m) => m.id === id) ?? null;
      },
      async countActivePartReferences(rawMaterialId: string) {
        return partsStore.filter((p) => p.rawMaterialId === rawMaterialId && p.isActive).length;
      },
      async findByNormalizedGrade(grade: string, excludeId?: string) {
        return (
          materials.find(
            (m) =>
              m.materialGrade.trim().toLowerCase() === grade.trim().toLowerCase() &&
              m.id !== excludeId,
          ) ?? null
        );
      },
      async findDetailsById() {
        return null;
      },
      async create(input: {
        materialGrade: string;
        materialNumber: string | null;
        description: string | null;
        createdBy: string;
        updatedBy: string;
      }) {
        const rec: RawMaterialRecord = {
          id: '22222222-2222-4222-8222-222222222201',
          materialGrade: input.materialGrade,
          materialNumber: input.materialNumber,
          description: input.description,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        materials.push(rec);
        return rec;
      },
      async update(
        id: string,
        input: {
          materialGrade?: string;
          materialNumber?: string | null;
          description?: string | null;
          isActive?: boolean;
          updatedBy: string;
        },
      ) {
        const idx = materials.findIndex((m) => m.id === id);
        if (idx === -1) return null;
        const next: RawMaterialRecord = {
          ...materials[idx]!,
          ...(input.materialGrade !== undefined ? { materialGrade: input.materialGrade } : {}),
          ...(input.materialNumber !== undefined ? { materialNumber: input.materialNumber } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        materials[idx] = next;
        return next;
      },
    };

    const sizeRepo = {
      async listByMaterialId() {
        return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
      },
      async findByIdAndMaterialId(sizeId: string, rawMaterialId: string) {
        return sizes.find((s) => s.id === sizeId && s.rawMaterialId === rawMaterialId) ?? null;
      },
      async findByIdAndMaterialIdForUpdate(sizeId: string, rawMaterialId: string) {
        return sizes.find((s) => s.id === sizeId && s.rawMaterialId === rawMaterialId) ?? null;
      },
      async findByNormalizedSize() {
        return null;
      },
      async findExistingNormalizedSizes() {
        return [];
      },
      async createMany(
        inputs: readonly {
          rawMaterialId: string;
          sizeLabel: string;
          normalizedSize: string;
          createdBy: string;
          updatedBy: string;
        }[],
      ) {
        return inputs.map((i) => {
          const rec: RawMaterialSizeRecord = {
            id: '33333333-3333-4333-8333-333333333301',
            rawMaterialId: i.rawMaterialId,
            sizeLabel: i.sizeLabel,
            normalizedSize: i.normalizedSize,
            isActive: true,
            createdBy: i.createdBy,
            updatedBy: i.updatedBy,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          sizes.push(rec);
          return rec;
        });
      },
      async update(
        sizeId: string,
        rawMaterialId: string,
        input: { isActive?: boolean; updatedBy: string },
      ) {
        const idx = sizes.findIndex((s) => s.id === sizeId && s.rawMaterialId === rawMaterialId);
        if (idx === -1) return null;
        const next: RawMaterialSizeRecord = {
          ...sizes[idx]!,
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        sizes[idx] = next;
        return next;
      },
      async countActivePartReferences(sizeId: string) {
        return partsStore.filter((p) => p.rawMaterialSizeId === sizeId && p.isActive).length;
      },
    };

    const partRepo = {
      async list() {
        return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
      },
      async findById(id: string) {
        return partsStore.find((p) => p.id === id) ?? null;
      },
      async findDetailsById() {
        return null;
      },
      async findByNormalizedPartNumber() {
        return null;
      },
      async create(input: {
        serialNumber: string | null;
        partNumber: string;
        drawingRevision: string | null;
        drawingRevisionDate: string | null;
        codeNumber: string | null;
        partDescription: string;
        rawMaterialId: string;
        rawMaterialSizeId: string;
        weightPerPieceKg: string;
        createdBy: string;
        updatedBy: string;
      }) {
        const rec: PartRecord = {
          id: '44444444-4444-4444-8444-444444444401',
          ...input,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        partsStore.push(rec);
        return rec;
      },
      async update(id: string, input: { isActive?: boolean; updatedBy: string }) {
        const idx = partsStore.findIndex((p) => p.id === id);
        if (idx === -1) return null;
        const next: PartRecord = {
          ...partsStore[idx]!,
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        partsStore[idx] = next;
        return next;
      },
    };

    const matSvc = createRawMaterialsService({
      repo: materialRepo,
      auditService: auditStub,
      runInTransaction: runTx,
    });
    const sizeSvc = createRawMaterialSizesService({
      sizeRepo,
      materialRepo,
      auditService: auditStub,
      runInTransaction: runTx,
    });
    const partSvc = createPartsService({
      partRepo,
      materialRepo,
      sizeRepo,
      auditService: auditStub,
      runInTransaction: runTx,
    });

    const mat = await matSvc.createRawMaterial({ materialGrade: 'EN3B' }, ACTOR);
    const [size] = await sizeSvc.addSizes(mat.id, [{ sizeLabel: 'Ø25.00' }], ACTOR);
    const part = await partSvc.createPart(
      {
        partNumber: 'THM0043181',
        partDescription: 'INPUT SHAFT',
        rawMaterialId: mat.id,
        rawMaterialSizeId: size!.id,
        weightPerPieceKg: '0.3560',
      },
      ACTOR,
    );

    // Active part blocks size deactivation and material deactivation
    await assert.rejects(
      () => sizeSvc.updateSize(mat.id, size!.id, { isActive: false }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () => matSvc.updateRawMaterial(mat.id, { isActive: false }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Deactivate part -> now size & material deactivation succeed
    await partSvc.updatePart(part.id, { isActive: false }, ACTOR);
    const deactivatedSize = await sizeSvc.updateSize(mat.id, size!.id, { isActive: false }, ACTOR);
    const deactivatedMat = await matSvc.updateRawMaterial(mat.id, { isActive: false }, ACTOR);
    assert.equal(deactivatedSize.isActive, false);
    assert.equal(deactivatedMat.isActive, false);

    // Reactivate material & size
    const reactivatedMat = await matSvc.updateRawMaterial(mat.id, { isActive: true }, ACTOR);
    const reactivatedSize = await sizeSvc.updateSize(mat.id, size!.id, { isActive: true }, ACTOR);
    assert.equal(reactivatedMat.isActive, true);
    assert.equal(reactivatedSize.isActive, true);
    assert.equal(auditLogs.at(-1)?.action, 'STATUS_CHANGE');
  });

  it('maps PostgreSQL 23505 unique constraint errors to 409 Conflict cleanly', async () => {
    const pgUniqueErr = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
    });

    const matSvc = createRawMaterialsService({
      repo: {
        async list() {
          return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
        },
        async findById() {
          return null;
        },
        async findByNormalizedGrade() {
          return null;
        },
        async findDetailsById() {
          return null;
        },
        async create() {
          throw pgUniqueErr;
        },
        async update() {
          return null;
        },
      },
      auditService: { async record() { return {} as never; } },
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
    });

    await assert.rejects(
      () => matSvc.createRawMaterial({ materialGrade: 'EN1A' }, ACTOR),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 409 &&
        !err.message.includes('duplicate key value'),
    );
  });

  it('enforces 401, 403 CSRF/RBAC, 400 validation, and 200/201 HTTP responses on Item Master middleware & controllers', async () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser('test-secret-that-is-at-least-32-characters-long'));

    const unauthApp = express();
    unauthApp.use(express.json());
    const realMatRouter = createRawMaterialRoutes(
      createRawMaterialsController(
        createRawMaterialsService({
          repo: {
            async list() {
              return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
            },
            async findById() { return null; },
            async findByNormalizedGrade() { return null; },
            async findDetailsById() { return null; },
            async create() { throw new Error('Not needed'); },
            async update() { return null; },
          },
        }),
      ),
      createRawMaterialSizesController(
        createRawMaterialSizesService({ materialRepo: { async findById() { return null; } } }),
      ),
      createRawMaterialSuppliersController(
        createRawMaterialSuppliersService({ materialRepo: { async findById() { return null; } } }),
      ),
    );
    const realPartRouter = createPartRoutes(
      createPartsController(
        createPartsService({
          partRepo: {
            async list() {
              return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
            },
            async findById() { return null; },
            async findDetailsById() { return null; },
            async findByNormalizedPartNumber() { return null; },
            async create() { throw new Error('Not needed'); },
            async update() { return null; },
          },
        }),
      ),
    );
    unauthApp.use('/api/v1/item-master/raw-materials', realMatRouter);
    unauthApp.use('/api/v1/item-master/parts', realPartRouter);
    unauthApp.use(errorMiddleware);

    // Verify 401 on real mounted routers
    const unauthServer = http.createServer(unauthApp);
    await new Promise<void>((resolve) => unauthServer.listen(0, '127.0.0.1', resolve));
    try {
      const addr = unauthServer.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const resMat = await fetch(`http://127.0.0.1:${port}/api/v1/item-master/raw-materials`);
      const resPart = await fetch(`http://127.0.0.1:${port}/api/v1/item-master/parts`);
      assert.equal(resMat.status, 401);
      assert.equal(resPart.status, 401);
    } finally {
      await new Promise<void>((resolve) => unauthServer.close(() => resolve()));
    }

    // Verify CSRF, RBAC, and Zod validation middleware chain with authenticated actor
    const sessionId = '99999999-9999-4999-8999-999999999999';
    const csrfSecret = 'test-csrf-secret-32-chars-minimum!';
    const allowedOrigin = 'http://localhost:5173';
    const validCsrf = issueCsrfToken(sessionId, csrfSecret);
    const requireCsrf = createCsrfMiddleware({
      getAllowedOrigins: () => [allowedOrigin],
      getCsrfSecret: () => csrfSecret,
      securityEventRepo: { async record() { return {} as never; } },
    });
    const { requirePermission } = createRbacMiddleware({
      securityEventRepo: { async record() { return {} as never; } },
    });

    let grantedPermissions: string[] = [];
    app.use((req, _res, next) => {
      req.user = {
        id: ACTOR.userId,
        email: 'engineer@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'role-1', code: 'TEST', name: 'Test Role' }],
        permissions: grantedPermissions,
      };
      req.authSessionId = sessionId;
      next();
    });

    const partsCtrl = createPartsController(
      createPartsService({
        partRepo: {
          async list() {
            return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
          },
          async findById() { return null; },
          async findDetailsById() { return null; },
          async findByNormalizedPartNumber() { return null; },
          async create() { throw new Error('Not needed'); },
          async update() { return null; },
        },
      }),
    );
    const matCtrl = createRawMaterialsController(
      createRawMaterialsService({
        repo: {
          async list() {
            return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
          },
          async findById() { return null; },
          async findByNormalizedGrade() { return null; },
          async findDetailsById() { return null; },
          async create(input) {
            return {
              id: '22222222-2222-4222-8222-222222222201',
              ...input,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
          },
          async update() { return null; },
        },
        auditService: { async record() { return {} as never; } },
        runInTransaction: async (fn) => fn({} as DatabaseTransaction),
      }),
    );

    app.get('/parts', requirePermission('item_master.parts.view'), partsCtrl.list);
    app.post(
      '/raw-materials',
      requireCsrf,
      requirePermission('item_master.raw_materials.create'),
      validateRequest(createRawMaterialValidation),
      matCtrl.create,
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      // 1. Missing CSRF on POST -> 403
      grantedPermissions = ['item_master.raw_materials.create'];
      const noCsrfRes = await fetch(`${base}/raw-materials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ materialGrade: 'EN1A' }),
      });
      assert.equal(noCsrfRes.status, 403);

      // 2. Missing RBAC permission on GET -> 403
      grantedPermissions = [];
      const noPermRes = await fetch(`${base}/parts`);
      assert.equal(noPermRes.status, 403);

      // 3. Valid CSRF + permission + client-supplied createdBy -> 400
      grantedPermissions = ['item_master.raw_materials.create'];
      const auditInjectRes = await fetch(`${base}/raw-materials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: allowedOrigin,
          Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
          [authConfig.csrf.headerName]: validCsrf,
        },
        body: JSON.stringify({ materialGrade: 'EN1A', createdBy: ACTOR.userId }),
      });
      assert.equal(auditInjectRes.status, 400);

      // 4. Valid CSRF + permission + valid payload -> 201
      const createdRes = await fetch(`${base}/raw-materials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: allowedOrigin,
          Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
          [authConfig.csrf.headerName]: validCsrf,
        },
        body: JSON.stringify({ materialGrade: 'EN1A', materialNumber: '1.0715' }),
      });
      assert.equal(createdRes.status, 201);

      // 5. Valid view permission on GET -> 200
      grantedPermissions = ['item_master.parts.view'];
      const okRes = await fetch(`${base}/parts`);
      assert.equal(okRes.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
