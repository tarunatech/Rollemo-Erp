import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import { bomRepository, type BomRepositoryContract } from './bom.repository.js';
import {
  ALLOWED_BOM_UOMS,
  ALLOWED_RAW_MATERIAL_UOMS,
  BOM_EXPLOSION_MAX_DEPTH,
  type BomComponentType,
  type BomDependencyEdge,
  type BomDetailView,
  type BomHeaderRecord,
  type BomLineRecord,
  type BomListFilters,
  type BomMakeBuy,
  type BomRevisionDetailView,
  type BomRevisionRecord,
  type BomRevisionSummary,
  type PartItemType,
} from './bom.types.js';

export interface CreateBomInput {
  parentPartId: string;
  description?: string | null;
  notes?: string | null;
  effectiveFrom?: string | null;
}

export interface CreateBomLineInputDto {
  lineNumber: number;
  componentType: BomComponentType;
  componentPartId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  quantityPerParent: string;
  uom?: string;
  scrapPct?: string;
  makeBuy?: BomMakeBuy;
  notes?: string | null;
}

export interface UpdateBomLineInputDto {
  lineNumber?: number;
  componentType?: BomComponentType;
  componentPartId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  quantityPerParent?: string;
  uom?: string;
  scrapPct?: string;
  makeBuy?: BomMakeBuy;
  notes?: string | null;
}

export interface BomServiceDependencies {
  repo?: BomRepositoryContract;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const direct = (err as { code?: string }).code === '23505';
  const cause = (err as { cause?: unknown }).cause;
  const nested =
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: string }).code === '23505';
  return direct || nested;
}

export function resolveAndValidateMakeBuy(input: {
  componentType: BomComponentType;
  partItemType?: PartItemType;
  requestedMakeBuy?: BomMakeBuy;
}): BomMakeBuy {
  if (input.componentType === 'RAW_MATERIAL_SIZE') {
    if (input.requestedMakeBuy && input.requestedMakeBuy !== 'BUY') {
      throw ApiError.badRequest('RAW_MATERIAL_SIZE components must use makeBuy = BUY');
    }
    return 'BUY';
  }

  const itemType = input.partItemType ?? 'MANUFACTURED';
  if (itemType === 'BOUGHT_OUT') {
    if (input.requestedMakeBuy && input.requestedMakeBuy !== 'BUY') {
      throw ApiError.badRequest('BOUGHT_OUT part components must use makeBuy = BUY');
    }
    return 'BUY';
  }

  if (itemType === 'ASSEMBLY' || itemType === 'FINISHED_GOOD') {
    if (input.requestedMakeBuy && input.requestedMakeBuy !== 'MAKE') {
      throw ApiError.badRequest(`${itemType} part components must use makeBuy = MAKE`);
    }
    return 'MAKE';
  }

  return input.requestedMakeBuy ?? 'MAKE';
}

export function detectDependencyCycle(input: {
  startParentPartId: string;
  targetRevisionId: string;
  proposedComponentPartIds: readonly string[];
  allEdges: readonly BomDependencyEdge[];
  maxDepth?: number;
}): void {
  const maxDepth = input.maxDepth ?? BOM_EXPLOSION_MAX_DEPTH;
  const adjacency = new Map<string, Set<string>>();

  for (const edge of input.allEdges) {
    if (edge.revisionId === input.targetRevisionId) {
      continue;
    }
    let set = adjacency.get(edge.parentPartId);
    if (!set) {
      set = new Set();
      adjacency.set(edge.parentPartId, set);
    }
    set.add(edge.componentPartId);
  }

  if (input.proposedComponentPartIds.length > 0) {
    let set = adjacency.get(input.startParentPartId);
    if (!set) {
      set = new Set();
      adjacency.set(input.startParentPartId, set);
    }
    for (const compId of input.proposedComponentPartIds) {
      if (compId === input.startParentPartId) {
        throw ApiError.conflict('Circular BOM dependency detected: a BOM cannot reference its own parent part');
      }
      set.add(compId);
    }
  }

  const dfs = (currentPartId: string, depth: number, path: Set<string>): void => {
    if (depth > maxDepth) {
      throw ApiError.conflict(`BOM dependency depth exceeds maximum allowed limit (${maxDepth})`);
    }
    const neighbors = adjacency.get(currentPartId);
    if (!neighbors) return;

    for (const nextPartId of neighbors) {
      if (nextPartId === input.startParentPartId || path.has(nextPartId)) {
        throw ApiError.conflict(
          'Circular BOM dependency detected in component hierarchy',
        );
      }
      path.add(nextPartId);
      dfs(nextPartId, depth + 1, path);
      path.delete(nextPartId);
    }
  };

  const initialPath = new Set<string>([input.startParentPartId]);
  dfs(input.startParentPartId, 1, initialPath);
}

export function createBomService(deps: BomServiceDependencies = {}) {
  const repo = deps.repo ?? bomRepository;
  const seq = deps.sequenceService ?? documentSequenceService;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function resolveValidatedLineFields(
    parentPartId: string,
    input: {
      componentType: BomComponentType;
      componentPartId: string | null;
      rawMaterialId: string | null;
      rawMaterialSizeId: string | null;
      uom?: string;
      makeBuy?: BomMakeBuy;
    },
    tx: DatabaseTransaction,
  ): Promise<{
    componentPartId: string | null;
    rawMaterialId: string | null;
    rawMaterialSizeId: string | null;
    uom: string;
    makeBuy: BomMakeBuy;
  }> {
    if (input.componentType === 'PART') {
      if (!input.componentPartId) {
        throw ApiError.badRequest('componentPartId is required for PART component lines');
      }
      if (input.componentPartId === parentPartId) {
        throw ApiError.conflict('A BOM line cannot reference its own parent part');
      }
      const part = await repo.findPartById(input.componentPartId, tx);
      if (!part) {
        throw ApiError.notFound('Referenced component part not found');
      }
      if (!part.isActive) {
        throw ApiError.conflict(`Component part "${part.partNumber}" is inactive`);
      }

      const resolvedUom = (input.uom ?? part.uom).trim().toUpperCase();
      if (resolvedUom !== part.uom.trim().toUpperCase()) {
        throw ApiError.badRequest(
          `UOM "${resolvedUom}" does not match component part "${part.partNumber}" UOM "${part.uom}"`,
        );
      }
      if (!(ALLOWED_BOM_UOMS as readonly string[]).includes(resolvedUom)) {
        throw ApiError.badRequest(`Unsupported UOM "${resolvedUom}"`);
      }

      const makeBuy = resolveAndValidateMakeBuy({
        componentType: 'PART',
        partItemType: part.itemType,
        requestedMakeBuy: input.makeBuy,
      });

      return {
        componentPartId: part.id,
        rawMaterialId: null,
        rawMaterialSizeId: null,
        uom: resolvedUom,
        makeBuy,
      };
    }

    if (!input.rawMaterialId || !input.rawMaterialSizeId) {
      throw ApiError.badRequest(
        'rawMaterialId and rawMaterialSizeId are required for RAW_MATERIAL_SIZE component lines',
      );
    }

    const matSize = await repo.findMaterialAndSize(
      input.rawMaterialId,
      input.rawMaterialSizeId,
      tx,
    );
    if (!matSize) {
      throw ApiError.notFound('Referenced raw material and size combination not found');
    }
    if (!matSize.materialIsActive) {
      throw ApiError.conflict(`Raw material "${matSize.materialGrade}" is inactive`);
    }
    if (!matSize.sizeIsActive) {
      throw ApiError.conflict(`Raw material size "${matSize.sizeLabel}" is inactive`);
    }

    const resolvedUom = (input.uom ?? 'KG').trim().toUpperCase();
    if (!(ALLOWED_RAW_MATERIAL_UOMS as readonly string[]).includes(resolvedUom)) {
      throw ApiError.badRequest(
        `UOM "${resolvedUom}" is invalid for RAW_MATERIAL_SIZE; allowed: ${ALLOWED_RAW_MATERIAL_UOMS.join(', ')}`,
      );
    }

    const makeBuy = resolveAndValidateMakeBuy({
      componentType: 'RAW_MATERIAL_SIZE',
      requestedMakeBuy: input.makeBuy,
    });

    return {
      componentPartId: null,
      rawMaterialId: matSize.rawMaterialId,
      rawMaterialSizeId: matSize.rawMaterialSizeId,
      uom: resolvedUom,
      makeBuy,
    };
  }

  return {
    async listBoms(filters: BomListFilters) {
      return repo.listHeaders(filters);
    },

    async getBomById(bomId: string): Promise<BomDetailView> {
      const detail = await repo.getDetailById(bomId);
      if (!detail) {
        throw ApiError.notFound('BOM not found');
      }
      return detail;
    },

    async createBom(
      input: CreateBomInput,
      actor: ActorContext,
    ): Promise<{ header: BomHeaderRecord; initialRevision: BomRevisionRecord }> {
      try {
        return await runTx(async (tx) => {
          const parentPart = await repo.findPartById(input.parentPartId, tx);
          if (!parentPart) {
            throw ApiError.notFound('Parent part not found');
          }
          if (!parentPart.isActive) {
            throw ApiError.conflict(`Parent part "${parentPart.partNumber}" is inactive`);
          }
          if (parentPart.itemType === 'BOUGHT_OUT') {
            throw ApiError.badRequest('A BOUGHT_OUT part cannot be the parent of a BOM');
          }

          const existing = await repo.findHeaderByParentPartId(parentPart.id, tx);
          if (existing) {
            throw ApiError.conflict(
              `A BOM (${existing.bomNumber}) already exists for part "${parentPart.partNumber}"`,
            );
          }

          const allocated = await seq.allocateNextNumber('BOM', { tx });

          const header = await repo.createHeader(
            {
              bomNumber: allocated.documentNumber,
              parentPartId: parentPart.id,
              description: input.description?.trim() || null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          const initialRevision = await repo.createRevision(
            {
              bomId: header.id,
              revisionNumber: 1,
              status: 'DRAFT',
              effectiveFrom: input.effectiveFrom ?? null,
              notes: input.notes?.trim() || null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'BOM_CREATED',
              module: 'bom',
              entityType: 'bom_header',
              entityId: header.id,
              previousValues: null,
              updatedValues: {
                bomNumber: header.bomNumber,
                parentPartId: header.parentPartId,
                description: header.description,
                initialRevisionId: initialRevision.id,
                revisionNumber: initialRevision.revisionNumber,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return { header, initialRevision };
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict('BOM already exists for this parent part or BOM number conflict');
        }
        throw err;
      }
    },

    async updateBomHeader(
      bomId: string,
      input: { description: string | null },
      actor: ActorContext,
    ): Promise<BomHeaderRecord> {
      return runTx(async (tx) => {
        const existing = await repo.lockHeaderForUpdate(bomId, tx);
        if (!existing) {
          throw ApiError.notFound('BOM not found');
        }
        const updated = await repo.updateHeaderDescription(
          bomId,
          input.description?.trim() || null,
          actor.userId,
          tx,
        );
        if (!updated) {
          throw ApiError.notFound('BOM not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'BOM_UPDATED',
            module: 'bom',
            entityType: 'bom_header',
            entityId: bomId,
            previousValues: { description: existing.description },
            updatedValues: { description: updated.description },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async setBomActiveStatus(
      bomId: string,
      isActive: boolean,
      actor: ActorContext,
    ): Promise<BomHeaderRecord> {
      return runTx(async (tx) => {
        const existing = await repo.lockHeaderForUpdate(bomId, tx);
        if (!existing) {
          throw ApiError.notFound('BOM not found');
        }
        if (existing.isActive === isActive) {
          return existing;
        }

        if (!isActive) {
          const usages = await repo.countActiveBomUsagesOfPart(existing.parentPartId, bomId, tx);
          if (usages > 0) {
            throw ApiError.conflict(
              'Cannot deactivate BOM while its parent part is referenced by an ACTIVE parent BOM',
            );
          }
        } else {
          const parentPart = await repo.findPartById(existing.parentPartId, tx);
          if (!parentPart || !parentPart.isActive) {
            throw ApiError.conflict('Cannot reactivate BOM because its parent part is inactive');
          }
        }

        const updated = await repo.updateHeaderActiveStatus(bomId, isActive, actor.userId, tx);
        if (!updated) {
          throw ApiError.notFound('BOM not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: isActive ? 'BOM_REACTIVATED' : 'BOM_DEACTIVATED',
            module: 'bom',
            entityType: 'bom_header',
            entityId: bomId,
            previousValues: { isActive: existing.isActive },
            updatedValues: { isActive: updated.isActive },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async listRevisions(bomId: string): Promise<BomRevisionSummary[]> {
      const header = await repo.findHeaderById(bomId);
      if (!header) {
        throw ApiError.notFound('BOM not found');
      }
      return repo.listRevisionsByBomId(bomId);
    },

    async getRevisionDetail(bomId: string, revisionId: string): Promise<BomRevisionDetailView> {
      const detail = await repo.getRevisionDetail(bomId, revisionId);
      if (!detail) {
        throw ApiError.notFound('BOM revision not found');
      }
      return detail;
    },

    async createRevision(
      bomId: string,
      input: { notes?: string | null; effectiveFrom?: string | null },
      actor: ActorContext,
    ): Promise<BomRevisionRecord> {
      try {
        return await runTx(async (tx) => {
          const header = await repo.lockHeaderForUpdate(bomId, tx);
          if (!header) {
            throw ApiError.notFound('BOM not found');
          }
          if (!header.isActive) {
            throw ApiError.conflict('Cannot create a new revision for an inactive BOM');
          }

          const latestRevision = await repo.findLatestRevisionByBomId(bomId, tx);
          const maxRev = await repo.getMaxRevisionNumber(bomId, tx);
          const nextRevNum = maxRev + 1;

          const created = await repo.createRevision(
            {
              bomId,
              revisionNumber: nextRevNum,
              status: 'DRAFT',
              effectiveFrom: input.effectiveFrom ?? null,
              notes: input.notes?.trim() || null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          let clonedCount = 0;
          if (latestRevision) {
            const sourceLines = await repo.listRawLinesByRevisionIds([latestRevision.id], tx);
            if (sourceLines.length > 0) {
              await repo.createManyLines(
                sourceLines.map((l) => ({
                  bomRevisionId: created.id,
                  lineNumber: l.lineNumber,
                  componentType: l.componentType,
                  componentPartId: l.componentPartId,
                  rawMaterialId: l.rawMaterialId,
                  rawMaterialSizeId: l.rawMaterialSizeId,
                  quantityPerParent: l.quantityPerParent,
                  uom: l.uom,
                  scrapPct: l.scrapPct,
                  makeBuy: l.makeBuy,
                  notes: l.notes,
                  createdBy: actor.userId,
                  updatedBy: actor.userId,
                })),
                tx,
              );
              clonedCount = sourceLines.length;
            }
          }

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'BOM_REVISION_CREATED',
              module: 'bom',
              entityType: 'bom_revision',
              entityId: created.id,
              previousValues: latestRevision
                ? { sourceRevisionId: latestRevision.id, sourceRevisionNumber: latestRevision.revisionNumber }
                : null,
              updatedValues: {
                bomId,
                revisionNumber: created.revisionNumber,
                status: created.status,
                clonedLineCount: clonedCount,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return created;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict('Concurrent revision creation conflict; please retry');
        }
        throw err;
      }
    },

    async listLines(bomId: string, revisionId: string) {
      const rev = await repo.findRevisionById(revisionId, bomId);
      if (!rev) {
        throw ApiError.notFound('BOM revision not found');
      }
      return repo.listLinesByRevisionId(revisionId);
    },

    async addLine(
      bomId: string,
      revisionId: string,
      input: CreateBomLineInputDto,
      actor: ActorContext,
    ): Promise<BomLineRecord> {
      try {
        return await runTx(async (tx) => {
          if (input.componentType === 'PART') {
            await repo.acquireDependencyGraphLock(tx);
          }
          const header = await repo.lockHeaderForUpdate(bomId, tx);
          if (!header) {
            throw ApiError.notFound('BOM not found');
          }
          if (!header.isActive) {
            throw ApiError.conflict('Cannot edit lines on an inactive BOM');
          }

          const revision = await repo.findRevisionById(revisionId, bomId, tx);
          if (!revision) {
            throw ApiError.notFound('BOM revision not found');
          }
          if (revision.status !== 'DRAFT') {
            throw ApiError.conflict(`BOM lines can only be added to DRAFT revisions (current: ${revision.status})`);
          }

          const resolved = await resolveValidatedLineFields(
            header.parentPartId,
            {
              componentType: input.componentType,
              componentPartId: input.componentPartId ?? null,
              rawMaterialId: input.rawMaterialId ?? null,
              rawMaterialSizeId: input.rawMaterialSizeId ?? null,
              uom: input.uom,
              makeBuy: input.makeBuy,
            },
            tx,
          );

          if (resolved.componentPartId) {
            const existingLines = await repo.listRawLinesByRevisionIds([revisionId], tx);
            const proposedPartIds = [
              ...existingLines
                .filter((l): l is BomLineRecord & { componentPartId: string } => Boolean(l.componentPartId))
                .map((l) => l.componentPartId),
              resolved.componentPartId,
            ];
            const allEdges = await repo.listAllRelevantDependencyEdges(tx);
            detectDependencyCycle({
              startParentPartId: header.parentPartId,
              targetRevisionId: revisionId,
              proposedComponentPartIds: proposedPartIds,
              allEdges,
            });
          }

          const created = await repo.createLine(
            {
              bomRevisionId: revisionId,
              lineNumber: input.lineNumber,
              componentType: input.componentType,
              componentPartId: resolved.componentPartId,
              rawMaterialId: resolved.rawMaterialId,
              rawMaterialSizeId: resolved.rawMaterialSizeId,
              quantityPerParent: input.quantityPerParent,
              uom: resolved.uom,
              scrapPct: input.scrapPct ?? '0.0000',
              makeBuy: resolved.makeBuy,
              notes: input.notes?.trim() || null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'BOM_LINE_ADDED',
              module: 'bom',
              entityType: 'bom_line',
              entityId: created.id,
              previousValues: null,
              updatedValues: {
                bomId,
                bomRevisionId: revisionId,
                lineNumber: created.lineNumber,
                componentType: created.componentType,
                componentPartId: created.componentPartId,
                rawMaterialId: created.rawMaterialId,
                rawMaterialSizeId: created.rawMaterialSizeId,
                quantityPerParent: created.quantityPerParent,
                uom: created.uom,
                scrapPct: created.scrapPct,
                makeBuy: created.makeBuy,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return created;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(`Line number ${input.lineNumber} already exists in this revision`);
        }
        throw err;
      }
    },

    async updateLine(
      bomId: string,
      revisionId: string,
      lineId: string,
      input: UpdateBomLineInputDto,
      actor: ActorContext,
    ): Promise<BomLineRecord> {
      try {
        return await runTx(async (tx) => {
          await repo.acquireDependencyGraphLock(tx);
          const header = await repo.lockHeaderForUpdate(bomId, tx);
          if (!header) {
            throw ApiError.notFound('BOM not found');
          }
          if (!header.isActive) {
            throw ApiError.conflict('Cannot edit lines on an inactive BOM');
          }

          const revision = await repo.findRevisionById(revisionId, bomId, tx);
          if (!revision) {
            throw ApiError.notFound('BOM revision not found');
          }
          if (revision.status !== 'DRAFT') {
            throw ApiError.conflict(`BOM lines can only be updated on DRAFT revisions (current: ${revision.status})`);
          }

          const existing = await repo.findLineById(lineId, revisionId, tx);
          if (!existing) {
            throw ApiError.notFound('BOM line not found');
          }

          const nextType = input.componentType ?? existing.componentType;
          const resolved = await resolveValidatedLineFields(
            header.parentPartId,
            {
              componentType: nextType,
              componentPartId:
                nextType === 'PART'
                  ? input.componentPartId !== undefined
                    ? input.componentPartId
                    : existing.componentPartId
                  : null,
              rawMaterialId:
                nextType === 'RAW_MATERIAL_SIZE'
                  ? input.rawMaterialId !== undefined
                    ? input.rawMaterialId
                    : existing.rawMaterialId
                  : null,
              rawMaterialSizeId:
                nextType === 'RAW_MATERIAL_SIZE'
                  ? input.rawMaterialSizeId !== undefined
                    ? input.rawMaterialSizeId
                    : existing.rawMaterialSizeId
                  : null,
              uom: input.uom ?? (input.componentType === undefined ? existing.uom : undefined),
              makeBuy: input.makeBuy ?? (input.componentType === undefined ? existing.makeBuy : undefined),
            },
            tx,
          );

          if (resolved.componentPartId) {
            const existingLines = await repo.listRawLinesByRevisionIds([revisionId], tx);
            const proposedPartIds = existingLines
              .map((l) => (l.id === lineId ? resolved.componentPartId : l.componentPartId))
              .filter((id): id is string => Boolean(id));
            const allEdges = await repo.listAllRelevantDependencyEdges(tx);
            detectDependencyCycle({
              startParentPartId: header.parentPartId,
              targetRevisionId: revisionId,
              proposedComponentPartIds: proposedPartIds,
              allEdges,
            });
          }

          const updated = await repo.updateLine(
            lineId,
            revisionId,
            {
              ...(input.lineNumber !== undefined ? { lineNumber: input.lineNumber } : {}),
              componentType: nextType,
              componentPartId: resolved.componentPartId,
              rawMaterialId: resolved.rawMaterialId,
              rawMaterialSizeId: resolved.rawMaterialSizeId,
              ...(input.quantityPerParent !== undefined
                ? { quantityPerParent: input.quantityPerParent }
                : {}),
              uom: resolved.uom,
              ...(input.scrapPct !== undefined ? { scrapPct: input.scrapPct } : {}),
              makeBuy: resolved.makeBuy,
              ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
              updatedBy: actor.userId,
            },
            tx,
          );
          if (!updated) {
            throw ApiError.notFound('BOM line not found');
          }

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'BOM_LINE_UPDATED',
              module: 'bom',
              entityType: 'bom_line',
              entityId: lineId,
              previousValues: {
                lineNumber: existing.lineNumber,
                componentType: existing.componentType,
                componentPartId: existing.componentPartId,
                rawMaterialSizeId: existing.rawMaterialSizeId,
                quantityPerParent: existing.quantityPerParent,
                uom: existing.uom,
                scrapPct: existing.scrapPct,
                makeBuy: existing.makeBuy,
              },
              updatedValues: {
                lineNumber: updated.lineNumber,
                componentType: updated.componentType,
                componentPartId: updated.componentPartId,
                rawMaterialSizeId: updated.rawMaterialSizeId,
                quantityPerParent: updated.quantityPerParent,
                uom: updated.uom,
                scrapPct: updated.scrapPct,
                makeBuy: updated.makeBuy,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return updated;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(`Line number ${input.lineNumber} already exists in this revision`);
        }
        throw err;
      }
    },

    async removeLine(
      bomId: string,
      revisionId: string,
      lineId: string,
      actor: ActorContext,
    ): Promise<void> {
      await runTx(async (tx) => {
        await repo.acquireDependencyGraphLock(tx);
        const header = await repo.lockHeaderForUpdate(bomId, tx);
        if (!header) {
          throw ApiError.notFound('BOM not found');
        }
        if (!header.isActive) {
          throw ApiError.conflict('Cannot remove lines from an inactive BOM');
        }

        const revision = await repo.findRevisionById(revisionId, bomId, tx);
        if (!revision) {
          throw ApiError.notFound('BOM revision not found');
        }
        if (revision.status !== 'DRAFT') {
          throw ApiError.conflict(`BOM lines can only be removed from DRAFT revisions (current: ${revision.status})`);
        }

        const existing = await repo.findLineById(lineId, revisionId, tx);
        if (!existing) {
          throw ApiError.notFound('BOM line not found');
        }

        const deleted = await repo.deleteLine(lineId, revisionId, tx);
        if (!deleted) {
          throw ApiError.notFound('BOM line not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'BOM_LINE_REMOVED',
            module: 'bom',
            entityType: 'bom_line',
            entityId: lineId,
            previousValues: {
              bomId,
              bomRevisionId: revisionId,
              lineNumber: existing.lineNumber,
              componentType: existing.componentType,
              componentPartId: existing.componentPartId,
              rawMaterialSizeId: existing.rawMaterialSizeId,
            },
            updatedValues: null,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });
    },

    async activateRevision(
      bomId: string,
      revisionId: string,
      actor: ActorContext,
    ): Promise<BomRevisionRecord> {
      return runTx(async (tx) => {
        // 1. Acquire graph-wide advisory lock BEFORE row locks
        await repo.acquireDependencyGraphLock(tx);

        // 2. Lock BOM header
        const header = await repo.lockHeaderForUpdate(bomId, tx);
        if (!header) {
          throw ApiError.notFound('BOM not found');
        }
        // 3. Verify BOM is active
        if (!header.isActive) {
          throw ApiError.conflict('Cannot activate a revision on an inactive BOM');
        }

        // 4-5. Verify revision belongs to BOM and is DRAFT
        const revision = await repo.findRevisionById(revisionId, bomId, tx);
        if (!revision) {
          throw ApiError.notFound('BOM revision not found');
        }
        if (revision.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT revisions can be activated (current: ${revision.status})`);
        }

        // 6. Verify >= 1 valid component line
        const lines = await repo.listRawLinesByRevisionIds([revisionId], tx);
        if (lines.length === 0) {
          throw ApiError.badRequest('Cannot activate an empty BOM revision without component lines');
        }

        // 7-9. Re-verify active components, make/buy, and UOM compatibility
        const partComponentIds: string[] = [];
        for (const line of lines) {
          const validated = await resolveValidatedLineFields(
            header.parentPartId,
            {
              componentType: line.componentType,
              componentPartId: line.componentPartId,
              rawMaterialId: line.rawMaterialId,
              rawMaterialSizeId: line.rawMaterialSizeId,
              uom: line.uom,
              makeBuy: line.makeBuy,
            },
            tx,
          );
          if (validated.componentPartId) {
            partComponentIds.push(validated.componentPartId);
          }
        }

        // 10. Cycle detection across dependency graph
        const allEdges = await repo.listAllRelevantDependencyEdges(tx);
        detectDependencyCycle({
          startParentPartId: header.parentPartId,
          targetRevisionId: revisionId,
          proposedComponentPartIds: partComponentIds,
          allEdges,
        });

        // 11. Supersede previous ACTIVE revision if present
        const prevActive = await repo.findActiveRevisionByBomId(bomId, tx);
        if (prevActive) {
          await repo.updateRevisionStatus(
            prevActive.id,
            {
              status: 'SUPERSEDED',
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'BOM_REVISION_SUPERSEDED',
              module: 'bom',
              entityType: 'bom_revision',
              entityId: prevActive.id,
              previousValues: { status: 'ACTIVE' },
              updatedValues: { status: 'SUPERSEDED', supersededByRevisionId: revisionId },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );
        }

        // 12. Activate target revision
        const now = new Date();
        const effectiveFrom = revision.effectiveFrom ?? now.toISOString().slice(0, 10);
        const activated = await repo.updateRevisionStatus(
          revisionId,
          {
            status: 'ACTIVE',
            effectiveFrom,
            activatedBy: actor.userId,
            activatedAt: now,
            updatedBy: actor.userId,
          },
          tx,
        );
        if (!activated) {
          throw ApiError.notFound('BOM revision not found');
        }

        // 13. Update bom_headers.active_revision_id
        await repo.setHeaderActiveRevisionId(bomId, revisionId, actor.userId, tx);

        // 14. Record audit history
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'BOM_REVISION_ACTIVATED',
            module: 'bom',
            entityType: 'bom_revision',
            entityId: revisionId,
            previousValues: { status: 'DRAFT', activeRevisionId: header.activeRevisionId },
            updatedValues: {
              status: 'ACTIVE',
              activeRevisionId: revisionId,
              effectiveFrom,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return activated;
      });
    },
  };
}

export const bomService = createBomService();
