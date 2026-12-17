import assert from 'node:assert/strict';
import express from 'express';
import { describe, it } from 'node:test';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createBomController } from '../modules/bom/bom.controller.js';
import type { BomRepositoryContract } from '../modules/bom/bom.repository.js';
import { createBomRoutes } from '../modules/bom/bom.routes.js';
import { createBomService } from '../modules/bom/bom.service.js';
import type {
  BomHeaderRecord,
  BomLineRecord,
  BomLineView,
  BomMaterialSizeLookup,
  BomPartLookup,
  BomRevisionRecord,
} from '../modules/bom/bom.types.js';
import { createBomExplosionService } from '../modules/bom/bomExplosion.service.js';
import { ApiError } from '../utils/ApiError.js';

const ACTOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '127.0.0.1',
  userAgent: 'node-test',
};

const PART_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PART_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PART_C_BO = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const PART_D_INACTIVE = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
const PART_E_ASM = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';
const RM_ID = '12121212-1212-4121-8121-121212121212';
const SIZE_ID = '34343434-3434-4343-8343-343434343434';

function createInMemoryBomEnv() {
  const now = new Date('2026-12-16T10:00:00Z');
  const headers: BomHeaderRecord[] = [];
  const revisions: BomRevisionRecord[] = [];
  const lines: BomLineRecord[] = [];
  const audits: Array<{ action: string; entityType: string; entityId: string | null }> = [];
  let lockCalls = 0;
  let seqCounter = 0;

  const partsMap = new Map<string, BomPartLookup>([
    [
      PART_A,
      {
        id: PART_A,
        partNumber: 'PROD-A',
        partDescription: 'Finished Product A',
        itemType: 'FINISHED_GOOD',
        uom: 'NOS',
        isActive: true,
      },
    ],
    [
      PART_B,
      {
        id: PART_B,
        partNumber: 'ASM-B',
        partDescription: 'Assembly B',
        itemType: 'ASSEMBLY',
        uom: 'PCS',
        isActive: true,
      },
    ],
    [
      PART_C_BO,
      {
        id: PART_C_BO,
        partNumber: 'BO-C',
        partDescription: 'Bought-out Bolt C',
        itemType: 'BOUGHT_OUT',
        uom: 'NOS',
        isActive: true,
      },
    ],
    [
      PART_D_INACTIVE,
      {
        id: PART_D_INACTIVE,
        partNumber: 'PART-D-INACT',
        partDescription: 'Inactive Part D',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        isActive: false,
      },
    ],
    [
      PART_E_ASM,
      {
        id: PART_E_ASM,
        partNumber: 'ASM-E',
        partDescription: 'Assembly E without child BOM',
        itemType: 'SUBASSEMBLY',
        uom: 'NOS',
        isActive: true,
      },
    ],
  ]);

  const matSizeMap = new Map<string, BomMaterialSizeLookup>([
    [
      `${RM_ID}:${SIZE_ID}`,
      {
        rawMaterialId: RM_ID,
        materialGrade: 'EN1A',
        materialNumber: '1.0715',
        materialIsActive: true,
        rawMaterialSizeId: SIZE_ID,
        sizeLabel: 'Ø20.00',
        sizeIsActive: true,
      },
    ],
  ]);

  const toLineView = (l: BomLineRecord): BomLineView => {
    const p = l.componentPartId ? partsMap.get(l.componentPartId) ?? null : null;
    const ms =
      l.rawMaterialId && l.rawMaterialSizeId
        ? matSizeMap.get(`${l.rawMaterialId}:${l.rawMaterialSizeId}`) ?? null
        : null;
    return {
      id: l.id,
      bomRevisionId: l.bomRevisionId,
      lineNumber: l.lineNumber,
      componentType: l.componentType,
      quantityPerParent: l.quantityPerParent,
      uom: l.uom,
      scrapPct: l.scrapPct,
      makeBuy: l.makeBuy,
      notes: l.notes,
      componentPart: p,
      rawMaterial: ms
        ? {
            id: ms.rawMaterialId,
            materialGrade: ms.materialGrade,
            materialNumber: ms.materialNumber,
            isActive: ms.materialIsActive,
          }
        : null,
      rawMaterialSize: ms
        ? {
            id: ms.rawMaterialSizeId,
            sizeLabel: ms.sizeLabel,
            isActive: ms.sizeIsActive,
          }
        : null,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    };
  };

  let idCounter = 1;
  const nextUuid = () => `99999999-9999-4999-8999-${String(idCounter++).padStart(12, '0')}`;

  const repo: BomRepositoryContract = {
    async acquireDependencyGraphLock() {
      lockCalls += 1;
    },
    async lockHeaderForUpdate(bomId) {
      return headers.find((h) => h.id === bomId) ?? null;
    },
    async findHeaderById(bomId) {
      return headers.find((h) => h.id === bomId) ?? null;
    },
    async findHeaderByParentPartId(parentPartId) {
      return headers.find((h) => h.parentPartId === parentPartId) ?? null;
    },
    async listHeaders(filters) {
      const filtered = headers.filter((h) => {
        if (filters.isActive !== undefined && h.isActive !== filters.isActive) return false;
        if (filters.parentPartId && h.parentPartId !== filters.parentPartId) return false;
        if (filters.search) {
          const p = partsMap.get(h.parentPartId);
          const q = filters.search.toLowerCase();
          if (!h.bomNumber.toLowerCase().includes(q) && !p?.partNumber.toLowerCase().includes(q)) {
            return false;
          }
        }
        return true;
      });
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit).map((h) => {
        const p = partsMap.get(h.parentPartId)!;
        const revs = revisions.filter((r) => r.bomId === h.id);
        const activeRev = revs.find((r) => r.id === h.activeRevisionId) ?? null;
        const latestRev = [...revs].sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ?? null;
        return {
          id: h.id,
          bomNumber: h.bomNumber,
          description: h.description,
          isActive: h.isActive,
          parentPart: { ...p, drawingRevision: null },
          activeRevision: activeRev
            ? {
                id: activeRev.id,
                revisionNumber: activeRev.revisionNumber,
                status: activeRev.status,
                effectiveFrom: activeRev.effectiveFrom,
                activatedAt: activeRev.activatedAt,
              }
            : null,
          revisionCount: revs.length,
          latestRevisionStatus: latestRev?.status ?? null,
          createdAt: h.createdAt,
          updatedAt: h.updatedAt,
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
    async getDetailById(bomId) {
      const h = headers.find((x) => x.id === bomId);
      if (!h) return null;
      const p = partsMap.get(h.parentPartId)!;
      const revs = await this.listRevisionsByBomId(bomId);
      const activeRev = revs.find((r) => r.id === h.activeRevisionId) ?? null;
      return {
        id: h.id,
        bomNumber: h.bomNumber,
        description: h.description,
        isActive: h.isActive,
        parentPart: { ...p, drawingRevision: null },
        activeRevision: activeRev,
        revisions: revs,
        componentCount: activeRev?.lineCount ?? revs[0]?.lineCount ?? 0,
        createdAt: h.createdAt,
        updatedAt: h.updatedAt,
      };
    },
    async createHeader(input) {
      const rec: BomHeaderRecord = {
        id: nextUuid(),
        bomNumber: input.bomNumber,
        parentPartId: input.parentPartId,
        description: input.description,
        activeRevisionId: null,
        isActive: true,
        createdBy: input.createdBy,
        updatedBy: input.updatedBy,
        createdAt: now,
        updatedAt: now,
      };
      headers.push(rec);
      return rec;
    },
    async updateHeaderDescription(bomId, description, updatedBy) {
      const h = headers.find((x) => x.id === bomId);
      if (!h) return null;
      h.description = description;
      h.updatedBy = updatedBy;
      return h;
    },
    async updateHeaderActiveStatus(bomId, isActive, updatedBy) {
      const h = headers.find((x) => x.id === bomId);
      if (!h) return null;
      h.isActive = isActive;
      h.updatedBy = updatedBy;
      return h;
    },
    async setHeaderActiveRevisionId(bomId, activeRevisionId, updatedBy) {
      const h = headers.find((x) => x.id === bomId);
      if (!h) return null;
      h.activeRevisionId = activeRevisionId;
      h.updatedBy = updatedBy;
      return h;
    },
    async findRevisionById(revisionId, bomId) {
      return revisions.find((r) => r.id === revisionId && r.bomId === bomId) ?? null;
    },
    async findLatestRevisionByBomId(bomId) {
      return (
        revisions
          .filter((r) => r.bomId === bomId)
          .sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ?? null
      );
    },
    async findActiveRevisionByBomId(bomId) {
      return revisions.find((r) => r.bomId === bomId && r.status === 'ACTIVE') ?? null;
    },
    async findActiveRevisionByParentPartIds(parentPartIds) {
      const out = [];
      for (const h of headers) {
        if (!h.isActive || !parentPartIds.includes(h.parentPartId)) continue;
        const active = revisions.find((r) => r.bomId === h.id && r.status === 'ACTIVE');
        if (active) {
          out.push({
            parentPartId: h.parentPartId,
            bomId: h.id,
            bomNumber: h.bomNumber,
            revision: active,
          });
        }
      }
      return out;
    },
    async listRevisionsByBomId(bomId) {
      return revisions
        .filter((r) => r.bomId === bomId)
        .sort((a, b) => b.revisionNumber - a.revisionNumber)
        .map((r) => ({
          id: r.id,
          bomId: r.bomId,
          revisionNumber: r.revisionNumber,
          status: r.status,
          effectiveFrom: r.effectiveFrom,
          notes: r.notes,
          activatedBy: r.activatedBy,
          activatedAt: r.activatedAt,
          lineCount: lines.filter((l) => l.bomRevisionId === r.id).length,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
    },
    async getRevisionDetail(bomId, revisionId) {
      const h = headers.find((x) => x.id === bomId);
      const r = revisions.find((x) => x.id === revisionId && x.bomId === bomId);
      if (!h || !r) return null;
      const rLines = await this.listLinesByRevisionId(r.id);
      return {
        id: r.id,
        bomId: r.bomId,
        bomNumber: h.bomNumber,
        parentPartId: h.parentPartId,
        revisionNumber: r.revisionNumber,
        status: r.status,
        effectiveFrom: r.effectiveFrom,
        notes: r.notes,
        activatedBy: r.activatedBy,
        activatedAt: r.activatedAt,
        lineCount: rLines.length,
        lines: rLines,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    },
    async getMaxRevisionNumber(bomId) {
      return revisions
        .filter((r) => r.bomId === bomId)
        .reduce((max, r) => Math.max(max, r.revisionNumber), 0);
    },
    async createRevision(input) {
      const rec: BomRevisionRecord = {
        id: nextUuid(),
        bomId: input.bomId,
        revisionNumber: input.revisionNumber,
        status: input.status,
        effectiveFrom: input.effectiveFrom,
        notes: input.notes,
        activatedBy: null,
        activatedAt: null,
        createdBy: input.createdBy,
        updatedBy: input.updatedBy,
        createdAt: now,
        updatedAt: now,
      };
      revisions.push(rec);
      return rec;
    },
    async updateRevisionStatus(revisionId, input) {
      const r = revisions.find((x) => x.id === revisionId);
      if (!r) return null;
      r.status = input.status;
      if (input.effectiveFrom !== undefined) r.effectiveFrom = input.effectiveFrom;
      if (input.activatedBy !== undefined) r.activatedBy = input.activatedBy;
      if (input.activatedAt !== undefined) r.activatedAt = input.activatedAt;
      r.updatedBy = input.updatedBy;
      return r;
    },
    async listLinesByRevisionId(revisionId) {
      return lines
        .filter((l) => l.bomRevisionId === revisionId)
        .sort((a, b) => a.lineNumber - b.lineNumber)
        .map(toLineView);
    },
    async listRawLinesByRevisionIds(revisionIds) {
      return lines
        .filter((l) => revisionIds.includes(l.bomRevisionId))
        .sort((a, b) => a.lineNumber - b.lineNumber);
    },
    async findLineById(lineId, revisionId) {
      return lines.find((l) => l.id === lineId && l.bomRevisionId === revisionId) ?? null;
    },
    async createLine(input) {
      if (lines.some((l) => l.bomRevisionId === input.bomRevisionId && l.lineNumber === input.lineNumber)) {
        throw Object.assign(new Error('duplicate line_number'), { code: '23505' });
      }
      const rec: BomLineRecord = {
        id: nextUuid(),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      lines.push(rec);
      return rec;
    },
    async createManyLines(inputs) {
      const created: BomLineRecord[] = [];
      for (const inp of inputs) {
        created.push(await this.createLine(inp));
      }
      return created;
    },
    async updateLine(lineId, revisionId, input) {
      const l = lines.find((x) => x.id === lineId && x.bomRevisionId === revisionId);
      if (!l) return null;
      if (
        input.lineNumber !== undefined &&
        lines.some(
          (other) =>
            other.bomRevisionId === revisionId &&
            other.lineNumber === input.lineNumber &&
            other.id !== lineId,
        )
      ) {
        throw Object.assign(new Error('duplicate line_number'), { code: '23505' });
      }
      Object.assign(l, input);
      return l;
    },
    async deleteLine(lineId, revisionId) {
      const idx = lines.findIndex((l) => l.id === lineId && l.bomRevisionId === revisionId);
      if (idx === -1) return false;
      lines.splice(idx, 1);
      return true;
    },
    async findPartById(partId) {
      return partsMap.get(partId) ?? null;
    },
    async findMaterialSizeById(sizeId) {
      for (const entry of matSizeMap.values()) {
        if (entry.rawMaterialSizeId === sizeId) {
          return { id: entry.rawMaterialSizeId };
        }
      }
      return null;
    },
    async findMaterialAndSize(rawMaterialId, rawMaterialSizeId) {
      return matSizeMap.get(`${rawMaterialId}:${rawMaterialSizeId}`) ?? null;
    },
    async listAllRelevantDependencyEdges() {
      const edges = [];
      for (const l of lines) {
        if (l.componentType !== 'PART' || !l.componentPartId) continue;
        const r = revisions.find((x) => x.id === l.bomRevisionId);
        if (!r || (r.status !== 'ACTIVE' && r.status !== 'DRAFT')) continue;
        const h = headers.find((x) => x.id === r.bomId);
        if (!h) continue;
        edges.push({
          parentBomId: h.id,
          parentPartId: h.parentPartId,
          revisionId: r.id,
          revisionNumber: r.revisionNumber,
          revisionStatus: r.status,
          componentPartId: l.componentPartId,
        });
      }
      return edges;
    },
    async countActiveBomUsagesOfPart(partId, excludeBomId) {
      let count = 0;
      for (const l of lines) {
        if (l.componentType !== 'PART' || l.componentPartId !== partId) continue;
        const r = revisions.find((x) => x.id === l.bomRevisionId);
        const h = r ? headers.find((x) => x.id === r.bomId) : undefined;
        if (h && h.isActive && r?.status === 'ACTIVE' && h.id !== excludeBomId) {
          count += 1;
        }
      }
      return count;
    },
    async findDirectWhereUsedForParts(partIds, includeHistorical) {
      const out = [];
      for (const l of lines) {
        if (l.componentType !== 'PART' || !l.componentPartId || !partIds.includes(l.componentPartId)) {
          continue;
        }
        const r = revisions.find((x) => x.id === l.bomRevisionId);
        const h = r ? headers.find((x) => x.id === r.bomId) : undefined;
        if (!r || !h) continue;
        if (!includeHistorical && (!h.isActive || r.status !== 'ACTIVE')) continue;
        const p = partsMap.get(h.parentPartId)!;
        out.push({
          level: 1,
          bomId: h.id,
          bomNumber: h.bomNumber,
          bomIsActive: h.isActive,
          parentPart: { ...p, drawingRevision: null },
          revisionId: r.id,
          revisionNumber: r.revisionNumber,
          revisionStatus: r.status,
          lineId: l.id,
          lineNumber: l.lineNumber,
          quantityPerParent: l.quantityPerParent,
          uom: l.uom,
          scrapPct: l.scrapPct,
          makeBuy: l.makeBuy,
        });
      }
      return out;
    },
    async findDirectWhereUsedForMaterialSize(sizeId, includeHistorical) {
      const out = [];
      for (const l of lines) {
        if (l.componentType !== 'RAW_MATERIAL_SIZE' || l.rawMaterialSizeId !== sizeId) continue;
        const r = revisions.find((x) => x.id === l.bomRevisionId);
        const h = r ? headers.find((x) => x.id === r.bomId) : undefined;
        if (!r || !h) continue;
        if (!includeHistorical && (!h.isActive || r.status !== 'ACTIVE')) continue;
        const p = partsMap.get(h.parentPartId)!;
        out.push({
          level: 1,
          bomId: h.id,
          bomNumber: h.bomNumber,
          bomIsActive: h.isActive,
          parentPart: { ...p, drawingRevision: null },
          revisionId: r.id,
          revisionNumber: r.revisionNumber,
          revisionStatus: r.status,
          lineId: l.id,
          lineNumber: l.lineNumber,
          quantityPerParent: l.quantityPerParent,
          uom: l.uom,
          scrapPct: l.scrapPct,
          makeBuy: l.makeBuy,
        });
      }
      return out;
    },
  };

  const service = createBomService({
    repo,
    sequenceService: {
      async allocateNextNumber() {
        seqCounter += 1;
        return {
          documentType: 'BOM',
          documentNumber: `BOM-2026-${String(seqCounter).padStart(6, '0')}`,
          prefix: 'BOM',
          period: '2026',
          sequenceNumber: seqCounter,
        };
      },
    },
    auditService: {
      async record(entry) {
        audits.push({
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
        });
        return {
          id: '00000000-0000-4000-8000-000000000001',
          actorUserId: entry.actorUserId ?? null,
          actorEmail: null,
          action: entry.action,
          module: entry.module,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          previousValues: entry.previousValues ?? null,
          updatedValues: entry.updatedValues ?? null,
          metadata: entry.metadata ?? {},
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          createdAt: now,
        };
      },
    },
    runInTransaction: async (fn) => fn({} as unknown as DatabaseTransaction),
  });

  const explosionService = createBomExplosionService({ repo });

  return {
    service,
    explosionService,
    repo,
    partsMap,
    audits,
    getLockCalls: () => lockCalls,
  };
}

describe('BOM Phase 3 — Backend API, Business Logic, Explosion & Where-Used', () => {
  it('manages BOM header creation, duplicate parent guard, BOUGHT_OUT rejection, pagination, and soft deactivation', async () => {
    const { service, audits } = createInMemoryBomEnv();

    await assert.rejects(
      () => service.createBom({ parentPartId: PART_C_BO }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const created = await service.createBom(
      { parentPartId: PART_A, description: 'Product A Master BOM' },
      ACTOR,
    );
    assert.equal(created.header.bomNumber, 'BOM-2026-000001');
    assert.equal(created.initialRevision.revisionNumber, 1);
    assert.equal(created.initialRevision.status, 'DRAFT');

    await assert.rejects(
      () => service.createBom({ parentPartId: PART_A }, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    const list = await service.listBoms({
      page: 1,
      limit: 25,
      isActive: true,
      sortBy: 'bomNumber',
      sortOrder: 'asc',
    });
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0]!.parentPart.partNumber, 'PROD-A');

    await service.setBomActiveStatus(created.header.id, false, ACTOR);
    await service.setBomActiveStatus(created.header.id, true, ACTOR);
    assert.ok(audits.some((a) => a.action === 'BOM_CREATED'));
    assert.ok(audits.some((a) => a.action === 'BOM_DEACTIVATED'));
    assert.ok(audits.some((a) => a.action === 'BOM_REACTIVATED'));
  });

  it('enforces component validation, make/buy rules, duplicate components on separate lines, and multi-level cycle detection', async () => {
    const { service, getLockCalls } = createInMemoryBomEnv();

    const bomA = await service.createBom({ parentPartId: PART_A }, ACTOR);
    const bomB = await service.createBom({ parentPartId: PART_B }, ACTOR);

    // Reject self-reference
    await assert.rejects(
      () =>
        service.addLine(
          bomA.header.id,
          bomA.initialRevision.id,
          {
            lineNumber: 1,
            componentType: 'PART',
            componentPartId: PART_A,
            quantityPerParent: '1.0000',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Reject RAW_MATERIAL_SIZE with MAKE
    await assert.rejects(
      () =>
        service.addLine(
          bomB.header.id,
          bomB.initialRevision.id,
          {
            lineNumber: 1,
            componentType: 'RAW_MATERIAL_SIZE',
            rawMaterialId: RM_ID,
            rawMaterialSizeId: SIZE_ID,
            quantityPerParent: '3.0000',
            uom: 'KG',
            makeBuy: 'MAKE',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Allow duplicate component PART_C_BO on different line numbers
    await service.addLine(
      bomB.header.id,
      bomB.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'PART',
        componentPartId: PART_C_BO,
        quantityPerParent: '2.0000',
        uom: 'NOS',
      },
      ACTOR,
    );
    await service.addLine(
      bomB.header.id,
      bomB.initialRevision.id,
      {
        lineNumber: 2,
        componentType: 'PART',
        componentPartId: PART_C_BO,
        quantityPerParent: '1.0000',
        uom: 'NOS',
      },
      ACTOR,
    );

    // Reject duplicate lineNumber
    await assert.rejects(
      () =>
        service.addLine(
          bomB.header.id,
          bomB.initialRevision.id,
          {
            lineNumber: 2,
            componentType: 'PART',
            componentPartId: PART_C_BO,
            quantityPerParent: '1.0000',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Add A -> B, then attempt B -> A (multi-level cycle must be rejected!)
    await service.addLine(
      bomA.header.id,
      bomA.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'PART',
        componentPartId: PART_B,
        quantityPerParent: '2.0000',
        uom: 'PCS',
      },
      ACTOR,
    );

    await assert.rejects(
      () =>
        service.addLine(
          bomB.header.id,
          bomB.initialRevision.id,
          {
            lineNumber: 3,
            componentType: 'PART',
            componentPartId: PART_A,
            quantityPerParent: '1.0000',
            uom: 'NOS',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    assert.ok(getLockCalls() >= 4);
  });

  it('activates revisions, supersedes previous active revision, clones lines, and blocks editing immutable revisions', async () => {
    const { service } = createInMemoryBomEnv();

    const bomB = await service.createBom({ parentPartId: PART_B }, ACTOR);
    // Reject empty activation
    await assert.rejects(
      () => service.activateRevision(bomB.header.id, bomB.initialRevision.id, ACTOR),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    await service.addLine(
      bomB.header.id,
      bomB.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'RAW_MATERIAL_SIZE',
        rawMaterialId: RM_ID,
        rawMaterialSizeId: SIZE_ID,
        quantityPerParent: '3.0000',
        uom: 'KG',
        scrapPct: '5.0000',
      },
      ACTOR,
    );

    const rev1Active = await service.activateRevision(
      bomB.header.id,
      bomB.initialRevision.id,
      ACTOR,
    );
    assert.equal(rev1Active.status, 'ACTIVE');

    // Editing ACTIVE revision line is blocked
    await assert.rejects(
      () =>
        service.addLine(
          bomB.header.id,
          rev1Active.id,
          {
            lineNumber: 2,
            componentType: 'PART',
            componentPartId: PART_C_BO,
            quantityPerParent: '1.0000',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Create Rev 2 -> clones Rev 1's line into DRAFT -> activate Rev 2 -> Rev 1 becomes SUPERSEDED
    const rev2 = await service.createRevision(bomB.header.id, { notes: 'Rev 2' }, ACTOR);
    assert.equal(rev2.revisionNumber, 2);
    assert.equal(rev2.status, 'DRAFT');

    const rev2Detail = await service.getRevisionDetail(bomB.header.id, rev2.id);
    assert.equal(rev2Detail.lines.length, 1);

    const rev2Active = await service.activateRevision(bomB.header.id, rev2.id, ACTOR);
    assert.equal(rev2Active.status, 'ACTIVE');

    const detail = await service.getBomById(bomB.header.id);
    assert.equal(detail.activeRevision?.id, rev2.id);
    const oldRev1 = detail.revisions.find((r) => r.id === rev1Active.id);
    assert.equal(oldRev1?.status, 'SUPERSEDED');
  });

  it('computes exact multi-level BOM tree, consolidated explosion with scrap (100 * 2 * 3 * 1.05 = 630 KG), and where-used', async () => {
    const { service, explosionService } = createInMemoryBomEnv();

    // Assembly B: 3 KG of EN1A Ø20.00 with 5% scrap
    const bomB = await service.createBom({ parentPartId: PART_B }, ACTOR);
    await service.addLine(
      bomB.header.id,
      bomB.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'RAW_MATERIAL_SIZE',
        rawMaterialId: RM_ID,
        rawMaterialSizeId: SIZE_ID,
        quantityPerParent: '3.0000',
        uom: 'KG',
        scrapPct: '5.0000',
      },
      ACTOR,
    );
    await service.activateRevision(bomB.header.id, bomB.initialRevision.id, ACTOR);

    // Product A: 2 PCS Assembly B + 1 NOS Subassembly E (missing child BOM -> warning)
    const bomA = await service.createBom({ parentPartId: PART_A }, ACTOR);
    await service.addLine(
      bomA.header.id,
      bomA.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'PART',
        componentPartId: PART_B,
        quantityPerParent: '2.0000',
        uom: 'PCS',
      },
      ACTOR,
    );
    await service.addLine(
      bomA.header.id,
      bomA.initialRevision.id,
      {
        lineNumber: 2,
        componentType: 'PART',
        componentPartId: PART_E_ASM,
        quantityPerParent: '1.0000',
        uom: 'NOS',
      },
      ACTOR,
    );
    await service.activateRevision(bomA.header.id, bomA.initialRevision.id, ACTOR);

    const tree = await explosionService.getRevisionTree(
      bomA.header.id,
      bomA.initialRevision.id,
      '100',
    );
    assert.equal(tree.nodes.length, 2);
    assert.equal(tree.nodes[0]!.grossQuantity, '200.0000');
    assert.equal(tree.nodes[0]!.children[0]!.netQuantity, '600.0000');
    assert.equal(tree.nodes[0]!.children[0]!.scrapQuantity, '30.0000');
    assert.equal(tree.nodes[0]!.children[0]!.grossQuantity, '630.0000');
    assert.equal(tree.nodes[1]!.missingActiveBom, true);
    assert.ok(tree.warnings.length >= 1);

    const explosion = await explosionService.getConsolidatedExplosion(
      bomA.header.id,
      bomA.initialRevision.id,
      '100',
    );
    const rmItem = explosion.consolidatedItems.find(
      (i) => i.componentType === 'RAW_MATERIAL_SIZE',
    );
    assert.ok(rmItem);
    assert.equal(rmItem.totalNetQuantity, '600.0000');
    assert.equal(rmItem.totalGrossQuantity, '630.0000');
    assert.equal(rmItem.uom, 'KG');

    // Where-used for Raw Material Size (level 1: Assembly B, level 2: Product A)
    const whereUsedSize = await explosionService.whereUsedForMaterialSize(SIZE_ID, false);
    assert.equal(whereUsedSize.length, 2);
    assert.equal(whereUsedSize[0]!.level, 1);
    assert.equal(whereUsedSize[1]!.level, 2);
    assert.equal(whereUsedSize[1]!.parentPart.partNumber, 'PROD-A');
  });

  it('enforces authentication and RBAC permissions on BOM Express router', async () => {
    const { createRbacMiddleware } = await import('../middleware/rbac.middleware.js');
    const rbac = createRbacMiddleware({
      securityEventRepo: {
        record: async () => undefined,
      },
    });
    const { service, explosionService } = createInMemoryBomEnv();
    const controller = createBomController(service, explosionService);
    const app = express();
    app.use(express.json());
    app.use('/api/v1/boms', createBomRoutes(controller));
    app.get(
      '/test-rbac/boms',
      (req, _res, next) => {
        const permsHeader = req.headers['x-test-perms'];
        req.authSessionId = '22222222-2222-4222-8222-222222222222';
        req.user = {
          id: ACTOR.userId,
          email: 'eng@rollamo.local',
          status: 'ACTIVE',
          employeeProfileId: null,
          roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
          permissions: typeof permsHeader === 'string' && permsHeader ? permsHeader.split(',') : [],
        };
        next();
      },
      rbac.requirePermission('bom.header.view'),
      controller.list,
    );
    app.use(errorMiddleware);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const base = `http://127.0.0.1:${addr.port}`;

      const unauth = await fetch(`${base}/api/v1/boms`);
      assert.equal(unauth.status, 401);

      const forbidden = await fetch(`${base}/test-rbac/boms`, {
        headers: { 'x-test-perms': 'item_master.parts.view' },
      });
      assert.equal(forbidden.status, 403);

      const okList = await fetch(`${base}/test-rbac/boms`, {
        headers: { 'x-test-perms': 'bom.header.view' },
      });
      assert.equal(okList.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces Make/Buy rules for ASSEMBLY and FINISHED_GOOD and separates MAKE vs BUY in consolidation', async () => {
    const { service, explosionService } = createInMemoryBomEnv();

    const bomA = await service.createBom({ parentPartId: PART_A }, ACTOR);

    // ASSEMBLY cannot be BUY
    await assert.rejects(
      () =>
        service.addLine(
          bomA.header.id,
          bomA.initialRevision.id,
          {
            lineNumber: 1,
            componentType: 'PART',
            componentPartId: PART_B,
            quantityPerParent: '1',
            makeBuy: 'BUY',
          },
          ACTOR,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // SUBASSEMBLY can appear as both MAKE and BUY on different lines and stay separate in consolidation
    await service.addLine(
      bomA.header.id,
      bomA.initialRevision.id,
      {
        lineNumber: 1,
        componentType: 'PART',
        componentPartId: PART_E_ASM,
        quantityPerParent: '2',
        makeBuy: 'MAKE',
      },
      ACTOR,
    );
    await service.addLine(
      bomA.header.id,
      bomA.initialRevision.id,
      {
        lineNumber: 2,
        componentType: 'PART',
        componentPartId: PART_E_ASM,
        quantityPerParent: '3',
        makeBuy: 'BUY',
      },
      ACTOR,
    );

    const explosion = await explosionService.getConsolidatedExplosion(
      bomA.header.id,
      bomA.initialRevision.id,
      '10',
    );
    const subEntries = explosion.consolidatedItems.filter((i) => i.componentId === PART_E_ASM);
    assert.equal(subEntries.length, 2);
    assert.equal(subEntries.find((e) => e.makeBuy === 'MAKE')?.totalGrossQuantity, '20.0000');
    assert.equal(subEntries.find((e) => e.makeBuy === 'BUY')?.totalGrossQuantity, '30.0000');

    // Non-existent raw material size returns 404
    await assert.rejects(
      () => explosionService.whereUsedForMaterialSize('99999999-9999-4999-8999-999999999999', false),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
  });
});
