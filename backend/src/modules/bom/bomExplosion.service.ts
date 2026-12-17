import { ApiError } from '../../utils/ApiError.js';
import { bomRepository, type BomRepositoryContract } from './bom.repository.js';
import {
  BOM_EXPLOSION_MAX_DEPTH,
  type BomConsolidatedItem,
  type BomExplosionResponse,
  type BomLineView,
  type BomTreeNode,
  type BomTreeResponse,
  type WhereUsedEntry,
} from './bom.types.js';

export interface Rational {
  num: bigint;
  den: bigint;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function makeRational(num: bigint, den: bigint): Rational {
  if (den === 0n) {
    throw new Error('Division by zero in BOM rational arithmetic');
  }
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcdBigInt(n, d);
  return { num: n / g, den: d / g };
}

export function parseDecimalToRational(value: string): Rational {
  const trimmed = value.trim();
  const neg = trimmed.startsWith('-');
  const unsigned = neg ? trimmed.slice(1) : trimmed;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const digits = `${intPart || '0'}${fracPart}`;
  const den = 10n ** BigInt(fracPart.length);
  const num = BigInt(digits) * (neg ? -1n : 1n);
  return makeRational(num, den);
}

export function addRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mulRational(a: Rational, b: Rational): Rational {
  return makeRational(a.num * b.num, a.den * b.den);
}

export function scrapMultiplierRational(scrapPct: string): Rational {
  const pct = parseDecimalToRational(scrapPct);
  return makeRational(100n * pct.den + pct.num, 100n * pct.den);
}

/**
 * Formats a Rational value rounded half-up to 4 decimal places.
 */
export function formatRationalHalfUp4(value: Rational): string {
  const neg = value.num < 0n;
  const absNum = neg ? -value.num : value.num;
  const scaledNum = absNum * 10_000n;
  const quotient = scaledNum / value.den;
  const remainder = scaledNum % value.den;
  const rounded = remainder * 2n >= value.den ? quotient + 1n : quotient;

  const intPart = rounded / 10_000n;
  const fracPart = String(rounded % 10_000n).padStart(4, '0');
  return `${neg && rounded > 0n ? '-' : ''}${intPart}.${fracPart}`;
}

export interface BomExplosionServiceDependencies {
  repo?: BomRepositoryContract;
}

export function createBomExplosionService(deps: BomExplosionServiceDependencies = {}) {
  const repo = deps.repo ?? bomRepository;

  async function buildTreeInternal(input: {
    bomId: string;
    revisionId: string;
    rootQtyStr: string;
    maxDepth: number;
  }): Promise<BomTreeResponse> {
    const header = await repo.getDetailById(input.bomId);
    if (!header) {
      throw ApiError.notFound('BOM not found');
    }
    const revisionDetail = await repo.getRevisionDetail(input.bomId, input.revisionId);
    if (!revisionDetail) {
      throw ApiError.notFound('BOM revision not found');
    }

    const rootQty = parseDecimalToRational(input.rootQtyStr);
    const warnings: string[] = [];
    const childLinesCache = new Map<
      string,
      { bomId: string; bomNumber: string; revisionId: string; revisionNumber: number; lines: BomLineView[] } | null
    >();

    async function loadActiveChildBom(partIds: readonly string[]) {
      const missingIds = partIds.filter((id) => !childLinesCache.has(id));
      if (missingIds.length === 0) return;

      const activeChildren = await repo.findActiveRevisionByParentPartIds(missingIds);
      const foundMap = new Map(activeChildren.map((c) => [c.parentPartId, c]));

      for (const partId of missingIds) {
        const match = foundMap.get(partId);
        if (!match) {
          childLinesCache.set(partId, null);
        } else {
          const lines = await repo.listLinesByRevisionId(match.revision.id);
          childLinesCache.set(partId, {
            bomId: match.bomId,
            bomNumber: match.bomNumber,
            revisionId: match.revision.id,
            revisionNumber: match.revision.revisionNumber,
            lines,
          });
        }
      }
    }

    async function expandLines(
      lines: readonly BomLineView[],
      parentGrossQty: Rational,
      level: number,
      ancestorPartIds: Set<string>,
    ): Promise<BomTreeNode[]> {
      if (level > input.maxDepth) {
        throw ApiError.conflict(`BOM explosion depth exceeded maxDepth (${input.maxDepth})`);
      }

      const partIdsToPrefetch = lines
        .filter((l) => l.componentType === 'PART' && l.componentPart)
        .map((l) => l.componentPart!.id);
      await loadActiveChildBom(partIdsToPrefetch);

      const result: BomTreeNode[] = [];

      for (const line of lines) {
        const qtyPerParent = parseDecimalToRational(line.quantityPerParent);
        const netQty = mulRational(parentGrossQty, qtyPerParent);
        const grossQty = mulRational(netQty, scrapMultiplierRational(line.scrapPct));
        const scrapQty = subRational(grossQty, netQty);

        if (line.componentType === 'RAW_MATERIAL_SIZE') {
          const rmId = line.rawMaterial?.id ?? '';
          const sizeId = line.rawMaterialSize?.id ?? '';
          result.push({
            level,
            lineId: line.id,
            lineNumber: line.lineNumber,
            componentType: 'RAW_MATERIAL_SIZE',
            componentId: sizeId,
            componentCode: line.rawMaterial?.materialGrade ?? rmId,
            componentName: `${line.rawMaterial?.materialGrade ?? ''} ${line.rawMaterialSize?.sizeLabel ?? ''}`.trim(),
            itemType: null,
            makeBuy: line.makeBuy,
            uom: line.uom,
            quantityPerParent: line.quantityPerParent,
            scrapPct: line.scrapPct,
            netQuantity: formatRationalHalfUp4(netQty),
            scrapQuantity: formatRationalHalfUp4(scrapQty),
            grossQuantity: formatRationalHalfUp4(grossQty),
            childBomId: null,
            childBomNumber: null,
            childRevisionId: null,
            childRevisionNumber: null,
            missingActiveBom: false,
            children: [],
          });
          continue;
        }

        const part = line.componentPart!;
        if (ancestorPartIds.has(part.id)) {
          throw ApiError.conflict(
            `Circular BOM dependency detected at part "${part.partNumber}"`,
          );
        }

        const childBom = line.makeBuy === 'MAKE' ? childLinesCache.get(part.id) ?? null : null;
        const expectsChildBom =
          line.makeBuy === 'MAKE' &&
          (part.itemType === 'ASSEMBLY' ||
            part.itemType === 'SUBASSEMBLY' ||
            part.itemType === 'FINISHED_GOOD');
        const missingActiveBom = expectsChildBom && childBom === null;

        if (missingActiveBom) {
          warnings.push(
            `Component "${part.partNumber}" (${part.itemType}) has no ACTIVE child BOM; treated as terminal leaf`,
          );
        }

        let children: BomTreeNode[] = [];
        if (childBom && childBom.lines.length > 0) {
          const nextAncestors = new Set(ancestorPartIds);
          nextAncestors.add(part.id);
          children = await expandLines(childBom.lines, grossQty, level + 1, nextAncestors);
        }

        result.push({
          level,
          lineId: line.id,
          lineNumber: line.lineNumber,
          componentType: 'PART',
          componentId: part.id,
          componentCode: part.partNumber,
          componentName: part.partDescription,
          itemType: part.itemType,
          makeBuy: line.makeBuy,
          uom: line.uom,
          quantityPerParent: line.quantityPerParent,
          scrapPct: line.scrapPct,
          netQuantity: formatRationalHalfUp4(netQty),
          scrapQuantity: formatRationalHalfUp4(scrapQty),
          grossQuantity: formatRationalHalfUp4(grossQty),
          childBomId: childBom?.bomId ?? null,
          childBomNumber: childBom?.bomNumber ?? null,
          childRevisionId: childBom?.revisionId ?? null,
          childRevisionNumber: childBom?.revisionNumber ?? null,
          missingActiveBom,
          children,
        });
      }

      return result;
    }

    const rootAncestors = new Set<string>([header.parentPart.id]);
    const nodes = await expandLines(revisionDetail.lines, rootQty, 1, rootAncestors);

    return {
      bomId: header.id,
      bomNumber: header.bomNumber,
      revisionId: revisionDetail.id,
      revisionNumber: revisionDetail.revisionNumber,
      revisionStatus: revisionDetail.status,
      parentPart: header.parentPart,
      rootQuantity: formatRationalHalfUp4(rootQty),
      maxDepth: input.maxDepth,
      warnings,
      nodes,
    };
  }

  return {
    async getRevisionTree(
      bomId: string,
      revisionId: string,
      rootQtyStr = '1.0000',
      maxDepth = BOM_EXPLOSION_MAX_DEPTH,
    ): Promise<BomTreeResponse> {
      return buildTreeInternal({ bomId, revisionId, rootQtyStr, maxDepth });
    },

    async getConsolidatedExplosion(
      bomId: string,
      revisionId: string,
      rootQtyStr = '1.0000',
      maxDepth = BOM_EXPLOSION_MAX_DEPTH,
    ): Promise<BomExplosionResponse> {
      const header = await repo.getDetailById(bomId);
      if (!header) {
        throw ApiError.notFound('BOM not found');
      }
      const revisionDetail = await repo.getRevisionDetail(bomId, revisionId);
      if (!revisionDetail) {
        throw ApiError.notFound('BOM revision not found');
      }

      const rootQty = parseDecimalToRational(rootQtyStr);
      const warnings: string[] = [];
      const childLinesCache = new Map<
        string,
        { bomId: string; bomNumber: string; revisionId: string; revisionNumber: number; lines: BomLineView[] } | null
      >();

      // Track UOM per component identity to prevent incompatible UOM aggregation
      const componentUomTracker = new Map<string, string>();
      const accumulator = new Map<
        string,
        {
          componentType: 'PART' | 'RAW_MATERIAL_SIZE';
          componentId: string;
          componentCode: string;
          componentName: string;
          itemType: BomConsolidatedItem['itemType'];
          makeBuy: BomConsolidatedItem['makeBuy'];
          uom: string;
          netQty: Rational;
          grossQty: Rational;
          sourceBomReferences: BomConsolidatedItem['sourceBomReferences'];
        }
      >();

      async function loadActiveChildBom(partIds: readonly string[]) {
        const missingIds = partIds.filter((id) => !childLinesCache.has(id));
        if (missingIds.length === 0) return;

        const activeChildren = await repo.findActiveRevisionByParentPartIds(missingIds);
        const foundMap = new Map(activeChildren.map((c) => [c.parentPartId, c]));
        for (const partId of missingIds) {
          const match = foundMap.get(partId);
          if (!match) {
            childLinesCache.set(partId, null);
          } else {
            const lines = await repo.listLinesByRevisionId(match.revision.id);
            childLinesCache.set(partId, {
              bomId: match.bomId,
              bomNumber: match.bomNumber,
              revisionId: match.revision.id,
              revisionNumber: match.revision.revisionNumber,
              lines,
            });
          }
        }
      }

      async function accumulate(
        lines: readonly BomLineView[],
        parentExactQty: Rational,
        currentBomId: string,
        currentBomNumber: string,
        currentRevNumber: number,
        level: number,
        ancestorPartIds: Set<string>,
      ): Promise<void> {
        if (level > maxDepth) {
          throw ApiError.conflict(`BOM explosion depth exceeded maxDepth (${maxDepth})`);
        }

        const partIds = lines
          .filter((l) => l.componentType === 'PART' && l.componentPart)
          .map((l) => l.componentPart!.id);
        await loadActiveChildBom(partIds);

        for (const line of lines) {
          const qtyPerParent = parseDecimalToRational(line.quantityPerParent);
          const exactNet = mulRational(parentExactQty, qtyPerParent);
          const exactGross = mulRational(exactNet, scrapMultiplierRational(line.scrapPct));

          const componentId =
            line.componentType === 'PART'
              ? line.componentPart!.id
              : line.rawMaterialSize!.id;
          const identityKey = `${line.componentType}:${componentId}`;
          const prevUom = componentUomTracker.get(identityKey);
          if (prevUom && prevUom !== line.uom) {
            throw ApiError.conflict(
              `Incompatible UOMs ("${prevUom}" vs "${line.uom}") encountered for component ${identityKey}`,
            );
          }
          componentUomTracker.set(identityKey, line.uom);

          const accKey = `${identityKey}:${line.makeBuy}:${line.uom}`;
          const existing = accumulator.get(accKey);

          const ref = {
            bomId: currentBomId,
            bomNumber: currentBomNumber,
            revisionNumber: currentRevNumber,
            lineNumber: line.lineNumber,
            level,
          };

          if (existing) {
            existing.netQty = addRational(existing.netQty, exactNet);
            existing.grossQty = addRational(existing.grossQty, exactGross);
            existing.sourceBomReferences.push(ref);
          } else {
            accumulator.set(accKey, {
              componentType: line.componentType,
              componentId,
              componentCode:
                line.componentType === 'PART'
                  ? line.componentPart!.partNumber
                  : (line.rawMaterial?.materialGrade ?? ''),
              componentName:
                line.componentType === 'PART'
                  ? line.componentPart!.partDescription
                  : `${line.rawMaterial?.materialGrade ?? ''} ${line.rawMaterialSize?.sizeLabel ?? ''}`.trim(),
              itemType: line.componentType === 'PART' ? line.componentPart!.itemType : null,
              makeBuy: line.makeBuy,
              uom: line.uom,
              netQty: exactNet,
              grossQty: exactGross,
              sourceBomReferences: [ref],
            });
          }

          if (line.componentType === 'PART' && line.componentPart) {
            const part = line.componentPart;
            if (ancestorPartIds.has(part.id)) {
              throw ApiError.conflict(
                `Circular BOM dependency detected at part "${part.partNumber}"`,
              );
            }
            const childBom = line.makeBuy === 'MAKE' ? childLinesCache.get(part.id) ?? null : null;
            const expectsChildBom =
              line.makeBuy === 'MAKE' &&
              (part.itemType === 'ASSEMBLY' ||
                part.itemType === 'SUBASSEMBLY' ||
                part.itemType === 'FINISHED_GOOD');
            if (expectsChildBom && !childBom) {
              warnings.push(
                `Component "${part.partNumber}" (${part.itemType}) has no ACTIVE child BOM; treated as terminal leaf`,
              );
            }
            if (childBom && childBom.lines.length > 0) {
              const nextAncestors = new Set(ancestorPartIds);
              nextAncestors.add(part.id);
              await accumulate(
                childBom.lines,
                exactGross,
                childBom.bomId,
                childBom.bomNumber,
                childBom.revisionNumber,
                level + 1,
                nextAncestors,
              );
            }
          }
        }
      }

      const rootAncestors = new Set<string>([header.parentPart.id]);
      await accumulate(
        revisionDetail.lines,
        rootQty,
        header.id,
        header.bomNumber,
        revisionDetail.revisionNumber,
        1,
        rootAncestors,
      );

      const consolidatedItems: BomConsolidatedItem[] = Array.from(accumulator.values()).map(
        (entry) => {
          const scrapQty = subRational(entry.grossQty, entry.netQty);
          return {
            componentType: entry.componentType,
            componentId: entry.componentId,
            componentCode: entry.componentCode,
            componentName: entry.componentName,
            itemType: entry.itemType,
            makeBuy: entry.makeBuy,
            uom: entry.uom,
            totalNetQuantity: formatRationalHalfUp4(entry.netQty),
            totalScrapQuantity: formatRationalHalfUp4(scrapQty),
            totalGrossQuantity: formatRationalHalfUp4(entry.grossQty),
            sourceBomReferences: entry.sourceBomReferences,
          };
        },
      );

      return {
        bomId: header.id,
        bomNumber: header.bomNumber,
        revisionId: revisionDetail.id,
        revisionNumber: revisionDetail.revisionNumber,
        revisionStatus: revisionDetail.status,
        parentPart: header.parentPart,
        rootQuantity: formatRationalHalfUp4(rootQty),
        warnings,
        consolidatedItems,
      };
    },

    async whereUsedForPart(
      partId: string,
      includeHistorical = false,
      maxDepth = BOM_EXPLOSION_MAX_DEPTH,
    ): Promise<WhereUsedEntry[]> {
      const part = await repo.findPartById(partId);
      if (!part) {
        throw ApiError.notFound('Part not found');
      }

      const results: WhereUsedEntry[] = [];
      const visitedParentParts = new Set<string>([partId]);
      let frontier: string[] = [partId];
      let level = 1;

      while (frontier.length > 0 && level <= maxDepth) {
        const direct = await repo.findDirectWhereUsedForParts(frontier, includeHistorical);
        const nextFrontier: string[] = [];

        for (const entry of direct) {
          results.push({ ...entry, level });
          if (!visitedParentParts.has(entry.parentPart.id)) {
            visitedParentParts.add(entry.parentPart.id);
            nextFrontier.push(entry.parentPart.id);
          }
        }

        frontier = nextFrontier;
        level += 1;
      }

      return results;
    },

    async whereUsedForMaterialSize(
      sizeId: string,
      includeHistorical = false,
      maxDepth = BOM_EXPLOSION_MAX_DEPTH,
    ): Promise<WhereUsedEntry[]> {
      const size = await repo.findMaterialSizeById(sizeId);
      if (!size) {
        throw ApiError.notFound('Raw material size not found');
      }
      const direct = await repo.findDirectWhereUsedForMaterialSize(sizeId, includeHistorical);
      const results: WhereUsedEntry[] = direct.map((entry) => ({ ...entry, level: 1 }));

      const visitedParentParts = new Set<string>();
      let frontier: string[] = [];
      for (const entry of direct) {
        if (!visitedParentParts.has(entry.parentPart.id)) {
          visitedParentParts.add(entry.parentPart.id);
          frontier.push(entry.parentPart.id);
        }
      }

      let level = 2;
      while (frontier.length > 0 && level <= maxDepth) {
        const upper = await repo.findDirectWhereUsedForParts(frontier, includeHistorical);
        const nextFrontier: string[] = [];

        for (const entry of upper) {
          results.push({ ...entry, level });
          if (!visitedParentParts.has(entry.parentPart.id)) {
            visitedParentParts.add(entry.parentPart.id);
            nextFrontier.push(entry.parentPart.id);
          }
        }

        frontier = nextFrontier;
        level += 1;
      }

      return results;
    },
  };
}

export const bomExplosionService = createBomExplosionService();
