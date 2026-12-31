import { ApiError } from '../../utils/ApiError.js';
import {
  addRational,
  formatRationalHalfUp4,
  makeRational,
  mulRational,
  parseDecimalToRational,
  scrapMultiplierRational,
  subRational,
  type Rational,
} from '../bom/bomExplosion.service.js';
import {
  FACTOR_6,
  formatFactor6,
  normalizeUom,
  parseFactor6,
  resolveBuiltInUomFactor6,
} from '../inventory/inventory.decimal.js';
import type {
  MrpComputedExplosionLine,
  MrpComputedRequirement,
  MrpComputedSupplySnapshot,
  MrpEngineBomRevision,
  MrpEngineDemandInput,
  MrpEngineInventoryItem,
  MrpEngineInventoryLot,
  MrpEngineManualSupplyInput,
  MrpRunComparisonItemDiff,
  MrpRunComparisonResult,
  MrpRunComputationResult,
  MrpShortageSourceTrace,
  MrpWarningItem,
} from './mrp.types.js';

const ZERO = makeRational(0n, 1n);

function maxZero(r: Rational): Rational {
  return r.num <= 0n ? ZERO : r;
}

function minDate(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

function resolveUomFactor(
  fromUomRaw: string,
  toUomRaw: string,
  invItem?: MrpEngineInventoryItem,
): bigint {
  const fromUom = normalizeUom(fromUomRaw);
  const toUom = normalizeUom(toUomRaw);
  if (fromUom === toUom) {
    return FACTOR_6;
  }
  const builtIn = resolveBuiltInUomFactor6(fromUom, toUom);
  if (builtIn !== null) {
    return builtIn;
  }
  if (invItem) {
    const conv = invItem.uomConversions.find(
      (c) => c.isActive && normalizeUom(c.fromUom) === fromUom && normalizeUom(invItem.baseUom) === toUom,
    );
    if (conv) {
      return parseFactor6(conv.toBaseFactor, 'UOM conversion factor');
    }
  }
  throw ApiError.badRequest(
    `Missing UOM conversion from "${fromUom}" to base UOM "${toUom}"${invItem ? ` for item ${invItem.itemKey}` : ''}`,
  );
}

/**
 * Pure deterministic MRP Gross-to-Net calculation engine.
 * Reuses exact Rational math from BOM explosion and exact UOM conversion rules from Inventory.
 * Never mutates Inventory balances, Sales Orders, BOMs, or Work Orders.
 */
export function computeMrpRun(params: {
  asOfDate: string;
  maxBomDepth: number;
  includeSafetyStock: boolean;
  demands: MrpEngineDemandInput[];
  bomByParentPartId: Map<string, MrpEngineBomRevision>;
  bomByRevisionId: Map<string, MrpEngineBomRevision>;
  inventoryByItemKey: Map<string, MrpEngineInventoryItem>;
  lotsByItemKey: Map<string, MrpEngineInventoryLot[]>;
  manualIncomingSupplies: MrpEngineManualSupplyInput[];
  workOrderIssuedByKey?: Map<string, string>;
}): MrpRunComputationResult {
  const warnings: MrpWarningItem[] = [];
  const explosionLines: MrpComputedExplosionLine[] = [];
  const supplySnapshots: MrpComputedSupplySnapshot[] = [];

  interface ItemAccumulator {
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    itemKey: string;
    partId: string | null;
    rawMaterialId: string | null;
    rawMaterialSizeId: string | null;
    itemCode: string;
    itemName: string;
    baseUom: string;
    grossQty: Rational;
    earliestRequiredDate: string | null;
    demandKeys: Set<string>;
    explosionLineCount: number;
    tracesByDemand: Map<string, MrpShortageSourceTrace>;
  }

  const accMap = new Map<string, ItemAccumulator>();
  let unmappedDemandCount = 0;
  let missingBomCount = 0;

  // M10-03: Mutable remaining unconsumed issued-material pool per (workOrderId:itemKey)
  // so repeated BOM lines or diamond sub-assemblies never double-deduct issued stock.
  const remainingWoIssued = new Map<string, Rational>();
  if (params.workOrderIssuedByKey) {
    for (const [k, v] of params.workOrderIssuedByKey.entries()) {
      const parsed = parseDecimalToRational(v);
      if (parsed.num > 0n) {
        remainingWoIssued.set(k, parsed);
      }
    }
  }

  function consumeWoIssued(workOrderId: string | null, itemKey: string, grossQty: Rational): Rational {
    if (!workOrderId) return grossQty;
    const poolKey = `${workOrderId}:${itemKey}`;
    const available = remainingWoIssued.get(poolKey);
    if (!available || available.num <= 0n) return grossQty;
    const diff = subRational(grossQty, available);
    if (diff.num <= 0n) {
      // Issued pool fully covers this line; leave remainder (available - grossQty) for subsequent lines
      remainingWoIssued.set(poolKey, subRational(available, grossQty));
      return ZERO;
    }
    remainingWoIssued.delete(poolKey);
    return diff;
  }

  function ensureAcc(meta: {
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    itemKey: string;
    partId: string | null;
    rawMaterialId: string | null;
    rawMaterialSizeId: string | null;
    itemCode: string;
    itemName: string;
    baseUom: string;
  }): ItemAccumulator {
    let acc = accMap.get(meta.itemKey);
    if (!acc) {
      acc = {
        ...meta,
        grossQty: ZERO,
        earliestRequiredDate: null,
        demandKeys: new Set(),
        explosionLineCount: 0,
        tracesByDemand: new Map(),
      };
      accMap.set(meta.itemKey, acc);
    }
    return acc;
  }

  function addLeafGross(
    meta: {
      itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
      itemKey: string;
      partId: string | null;
      rawMaterialId: string | null;
      rawMaterialSizeId: string | null;
      itemCode: string;
      itemName: string;
      baseUom: string;
    },
    baseGrossQty: Rational,
    demand: MrpEngineDemandInput,
  ) {
    const acc = ensureAcc(meta);
    acc.grossQty = addRational(acc.grossQty, baseGrossQty);
    acc.earliestRequiredDate = minDate(acc.earliestRequiredDate, demand.requiredByDate);
    acc.demandKeys.add(demand.key);
    acc.explosionLineCount += 1;

    const existingTrace = acc.tracesByDemand.get(demand.key);
    if (existingTrace) {
      const nextGross = addRational(parseDecimalToRational(existingTrace.contributedGrossQty), baseGrossQty);
      existingTrace.contributedGrossQty = formatRationalHalfUp4(nextGross);
    } else {
      acc.tracesByDemand.set(demand.key, {
        sourceType: demand.sourceType,
        sourceId: demand.workOrderId ?? demand.salesOrderItemId ?? demand.salesOrderId ?? demand.key,
        sourceReference: demand.sourceReference,
        partId: demand.partId ?? '',
        partNumber: demand.partNumber,
        requiredByDate: demand.requiredByDate,
        contributedGrossQty: formatRationalHalfUp4(baseGrossQty),
      });
    }
  }

  function explodeBom(
    demand: MrpEngineDemandInput,
    bomRev: MrpEngineBomRevision,
    parentQty: Rational,
    level: number,
    ancestorPartIds: Set<string>,
    parentPath: string,
  ) {
    if (level > params.maxBomDepth) {
      throw ApiError.conflict(
        `BOM explosion depth exceeded maxBomDepth (${params.maxBomDepth}) at ${parentPath}`,
      );
    }

    if (
      bomRev.effectiveFrom &&
      demand.requiredByDate &&
      bomRev.effectiveFrom > demand.requiredByDate
    ) {
      warnings.push({
        code: 'BOM_EFFECTIVE_AFTER_REQUIRED_DATE',
        severity: 'WARNING',
        message: `Active BOM ${bomRev.bomNumber} rev ${bomRev.revisionNumber} effective from ${bomRev.effectiveFrom} is after required-by date ${demand.requiredByDate}`,
        sourceReference: demand.sourceReference,
        partId: bomRev.parentPartId,
      });
    }

    for (const line of bomRev.lines) {
      const qtyPerParent = parseDecimalToRational(line.quantityPerParent);
      const netQty = mulRational(parentQty, qtyPerParent);
      const grossQty = mulRational(netQty, scrapMultiplierRational(line.scrapPct));
      const scrapQty = subRational(grossQty, netQty);

      if (line.componentType === 'RAW_MATERIAL_SIZE') {
        const sizeId = line.rawMaterialSizeId!;
        const rmId = line.rawMaterialId!;
        const itemKey = `RMS:${sizeId}`;
        const invItem = params.inventoryByItemKey.get(itemKey);
        const bomUom = normalizeUom(line.uom);
        const baseUom = invItem ? normalizeUom(invItem.baseUom) : bomUom;
        const factor6 = resolveUomFactor(bomUom, baseUom, invItem);
        const factorRational = makeRational(factor6, FACTOR_6);
        let baseGrossQty = mulRational(grossQty, factorRational);

        // Deduct material already issued to this active Work Order once from the remaining pool
        if (demand.sourceType === 'WORK_ORDER' && demand.workOrderId) {
          baseGrossQty = consumeWoIssued(demand.workOrderId, itemKey, baseGrossQty);
        }

        const itemCode = line.rawMaterialGrade ?? sizeId;
        const itemName = `${line.rawMaterialGrade ?? ''} ${line.rawMaterialSizeLabel ?? ''}`.trim() || itemKey;
        const pathSnapshot = `${parentPath} > ${itemCode}`;

        explosionLines.push({
          demandKey: demand.key,
          level,
          parentPartId: bomRev.parentPartId,
          componentType: 'RAW_MATERIAL_SIZE',
          componentPartId: null,
          rawMaterialId: rmId,
          rawMaterialSizeId: sizeId,
          itemKey,
          itemCodeSnapshot: itemCode,
          itemNameSnapshot: itemName,
          bomId: bomRev.bomId,
          bomRevisionId: bomRev.revisionId,
          bomLineId: line.bomLineId,
          makeBuy: line.makeBuy,
          qtyPerParent: line.quantityPerParent,
          scrapPct: line.scrapPct,
          netQty: formatRationalHalfUp4(netQty),
          scrapQty: formatRationalHalfUp4(scrapQty),
          grossQty: formatRationalHalfUp4(grossQty),
          bomUom,
          baseUom,
          uomConversionFactor: formatFactor6(factor6),
          baseGrossQty: formatRationalHalfUp4(baseGrossQty),
          requiredByDate: demand.requiredByDate,
          pathSnapshot,
          isLeafRequirement: true,
        });

        addLeafGross(
          {
            itemKind: 'RAW_MATERIAL_SIZE',
            itemKey,
            partId: null,
            rawMaterialId: rmId,
            rawMaterialSizeId: sizeId,
            itemCode,
            itemName,
            baseUom,
          },
          baseGrossQty,
          demand,
        );
        continue;
      }

      const partId = line.componentPartId!;
      const partCode = line.componentPartNumber ?? partId;
      const partName = line.componentPartDescription ?? partCode;
      const itemKey = `PART:${partId}`;
      const pathSnapshot = `${parentPath} > ${partCode}`;

      if (ancestorPartIds.has(partId)) {
        throw ApiError.conflict(`Circular BOM dependency detected at part "${partCode}" (${pathSnapshot})`);
      }

      const childBom = line.makeBuy === 'MAKE' ? params.bomByParentPartId.get(partId) ?? null : null;
      const isLeaf = !childBom || childBom.lines.length === 0;
      const expectsChildBom =
        line.makeBuy === 'MAKE' &&
        (line.componentPartItemType === 'ASSEMBLY' ||
          line.componentPartItemType === 'SUBASSEMBLY' ||
          line.componentPartItemType === 'FINISHED_GOOD');

      if (expectsChildBom && !childBom) {
        missingBomCount += 1;
        warnings.push({
          code: 'MISSING_ACTIVE_CHILD_BOM',
          severity: 'WARNING',
          message: `MAKE component "${partCode}" (${line.componentPartItemType}) has no ACTIVE child BOM; treated as leaf requirement`,
          sourceReference: demand.sourceReference,
          partId,
          itemKey,
        });
      }

      const invItem = params.inventoryByItemKey.get(itemKey);
      const bomUom = normalizeUom(line.uom);
      const baseUom = invItem ? normalizeUom(invItem.baseUom) : bomUom;
      const factor6 = resolveUomFactor(bomUom, baseUom, invItem);
      const factorRational = makeRational(factor6, FACTOR_6);
      let baseGrossQty = mulRational(grossQty, factorRational);

      if (isLeaf && demand.sourceType === 'WORK_ORDER' && demand.workOrderId) {
        baseGrossQty = consumeWoIssued(demand.workOrderId, itemKey, baseGrossQty);
      }

      explosionLines.push({
        demandKey: demand.key,
        level,
        parentPartId: bomRev.parentPartId,
        componentType: 'PART',
        componentPartId: partId,
        rawMaterialId: null,
        rawMaterialSizeId: null,
        itemKey,
        itemCodeSnapshot: partCode,
        itemNameSnapshot: partName,
        bomId: bomRev.bomId,
        bomRevisionId: bomRev.revisionId,
        bomLineId: line.bomLineId,
        makeBuy: line.makeBuy,
        qtyPerParent: line.quantityPerParent,
        scrapPct: line.scrapPct,
        netQty: formatRationalHalfUp4(netQty),
        scrapQty: formatRationalHalfUp4(scrapQty),
        grossQty: formatRationalHalfUp4(grossQty),
        bomUom,
        baseUom,
        uomConversionFactor: formatFactor6(factor6),
        baseGrossQty: formatRationalHalfUp4(baseGrossQty),
        requiredByDate: demand.requiredByDate,
        pathSnapshot,
        isLeafRequirement: isLeaf,
      });

      if (isLeaf) {
        addLeafGross(
          {
            itemKind: 'PART',
            itemKey,
            partId,
            rawMaterialId: null,
            rawMaterialSizeId: null,
            itemCode: partCode,
            itemName: partName,
            baseUom,
          },
          baseGrossQty,
          demand,
        );
      } else {
        const nextAncestors = new Set(ancestorPartIds);
        nextAncestors.add(partId);
        explodeBom(demand, childBom!, grossQty, level + 1, nextAncestors, pathSnapshot);
      }
    }
  }

  for (const demand of params.demands) {
    const netDemand = parseDecimalToRational(demand.netDemandQty);
    if (netDemand.num <= 0n) continue;

    if (!demand.partId) {
      unmappedDemandCount += 1;
      warnings.push({
        code: 'UNMAPPED_DEMAND_PART',
        severity: 'WARNING',
        message: `Demand line "${demand.sourceReference}" (${demand.partNumber}) could not be mapped to an active Item Master part and was skipped`,
        sourceReference: demand.sourceReference,
      });
      continue;
    }

    const bomRev = demand.bomRevisionId
      ? params.bomByRevisionId.get(demand.bomRevisionId) ?? null
      : params.bomByParentPartId.get(demand.partId) ?? null;

    if (!bomRev) {
      missingBomCount += 1;
      warnings.push({
        code: 'MISSING_ACTIVE_BOM',
        severity: 'WARNING',
        message: `No ACTIVE BOM found for "${demand.partNumber}" (${demand.sourceReference}); demand recorded as leaf part requirement`,
        sourceReference: demand.sourceReference,
        partId: demand.partId,
        itemKey: `PART:${demand.partId}`,
      });
      const itemKey = `PART:${demand.partId}`;
      const invItem = params.inventoryByItemKey.get(itemKey);
      const demandUom = normalizeUom(demand.uom);
      const baseUom = invItem ? normalizeUom(invItem.baseUom) : demandUom;
      const factor6 = resolveUomFactor(demandUom, baseUom, invItem);
      const baseGrossQty = mulRational(netDemand, makeRational(factor6, FACTOR_6));
      addLeafGross(
        {
          itemKind: 'PART',
          itemKey,
          partId: demand.partId,
          rawMaterialId: null,
          rawMaterialSizeId: null,
          itemCode: demand.partNumber,
          itemName: demand.partName,
          baseUom,
        },
        baseGrossQty,
        demand,
      );
      continue;
    }

    const isPinnedWoRev =
      demand.sourceType === 'WORK_ORDER' &&
      Boolean(demand.bomRevisionId) &&
      demand.bomRevisionId === bomRev.revisionId;

    if (bomRev.status !== 'ACTIVE') {
      if (isPinnedWoRev && bomRev.status === 'SUPERSEDED') {
        warnings.push({
          code: 'PINNED_SUPERSEDED_BOM_REVISION',
          severity: 'WARNING',
          message: `Work Order "${demand.sourceReference}" is pinned to SUPERSEDED BOM ${bomRev.bomNumber} rev ${bomRev.revisionNumber}; exploding pinned revision for historical consistency`,
          sourceReference: demand.sourceReference,
          partId: demand.partId,
        });
      } else {
        throw ApiError.conflict(
          `Cannot explode non-ACTIVE BOM revision ${bomRev.bomNumber} rev ${bomRev.revisionNumber} (status: ${bomRev.status})`,
        );
      }
    }

    const ancestors = new Set<string>([demand.partId]);
    explodeBom(demand, bomRev, netDemand, 1, ancestors, demand.partNumber);
  }

  // Deduplicate manual incoming supplies strictly by sourceKey
  const seenSupplyKeys = new Set<string>();
  const manualSupplyByItem = new Map<string, MrpEngineManualSupplyInput[]>();
  for (const sup of params.manualIncomingSupplies) {
    const dedupKey = `EXPECTED_RECEIPT_MANUAL:${sup.sourceKey.trim().toUpperCase()}`;
    if (seenSupplyKeys.has(dedupKey)) {
      warnings.push({
        code: 'DUPLICATE_INCOMING_SUPPLY_IGNORED',
        severity: 'WARNING',
        message: `Duplicate expected incoming supply "${sup.sourceKey}" ignored to prevent double-counting`,
        sourceReference: sup.sourceReference,
        itemKey: sup.itemKey,
      });
      continue;
    }
    seenSupplyKeys.add(dedupKey);
    const list = manualSupplyByItem.get(sup.itemKey) ?? [];
    list.push(sup);
    manualSupplyByItem.set(sup.itemKey, list);
  }

  const requirements: MrpComputedRequirement[] = [];
  let totalGrossSum = ZERO;
  let totalShortageSum = ZERO;

  const sortedItemKeys = Array.from(accMap.keys()).sort();
  for (const itemKey of sortedItemKeys) {
    const acc = accMap.get(itemKey)!;
    const invItem = params.inventoryByItemKey.get(itemKey);
    const lots = params.lotsByItemKey.get(itemKey) ?? [];

    let eligibleAvailable = ZERO;
    let reserved = ZERO;
    let quarantined = ZERO;
    let rejected = ZERO;
    let expired = ZERO;
    let eligibleIncoming = ZERO;
    let earliestIncomingDate: string | null = null;

    for (const lot of lots) {
      const avail = parseDecimalToRational(lot.availableQty);
      const resv = parseDecimalToRational(lot.reservedQty);
      const quar = parseDecimalToRational(lot.quarantinedQty);
      const rej = parseDecimalToRational(lot.rejectedQty);
      const isExpiredByDate = Boolean(lot.expiryDate && lot.expiryDate < params.asOfDate);

      if (resv.num > 0n) {
        reserved = addRational(reserved, resv);
        supplySnapshots.push({
          itemKey,
          itemConfigId: lot.itemConfigId,
          sourceType: 'INVENTORY_RESERVED',
          sourceKey: `${lot.id}:RESERVED`,
          sourceReference: lot.lotNumber,
          qty: formatRationalHalfUp4(resv),
          uom: acc.baseUom,
          expectedDate: null,
          isEligible: false,
          exclusionReason: 'Already reserved/allocated to existing demand',
        });
      }
      if (quar.num > 0n) {
        quarantined = addRational(quarantined, quar);
        supplySnapshots.push({
          itemKey,
          itemConfigId: lot.itemConfigId,
          sourceType: 'INVENTORY_QUARANTINED',
          sourceKey: `${lot.id}:QUARANTINED`,
          sourceReference: lot.lotNumber,
          qty: formatRationalHalfUp4(quar),
          uom: acc.baseUom,
          expectedDate: null,
          isEligible: false,
          exclusionReason: 'Quarantined or pending QC disposition',
        });
      }
      if (rej.num > 0n) {
        rejected = addRational(rejected, rej);
        supplySnapshots.push({
          itemKey,
          itemConfigId: lot.itemConfigId,
          sourceType: 'INVENTORY_REJECTED',
          sourceKey: `${lot.id}:REJECTED`,
          sourceReference: lot.lotNumber,
          qty: formatRationalHalfUp4(rej),
          uom: acc.baseUom,
          expectedDate: null,
          isEligible: false,
          exclusionReason: 'Rejected/scrapped stock is ineligible',
        });
      }
      if (avail.num > 0n) {
        const isEligibleLot =
          (lot.qualityStatus === 'ACCEPTED' || lot.qualityStatus === 'PARTIALLY_ACCEPTED') &&
          !lot.hasQcHold &&
          !lot.hasExpiryHold &&
          !isExpiredByDate;

        if (isEligibleLot) {
          eligibleAvailable = addRational(eligibleAvailable, avail);
          supplySnapshots.push({
            itemKey,
            itemConfigId: lot.itemConfigId,
            sourceType: 'INVENTORY_AVAILABLE',
            sourceKey: `${lot.id}:AVAILABLE`,
            sourceReference: lot.lotNumber,
            qty: formatRationalHalfUp4(avail),
            uom: acc.baseUom,
            expectedDate: null,
            isEligible: true,
            exclusionReason: null,
          });
        } else if (lot.hasExpiryHold || isExpiredByDate) {
          expired = addRational(expired, avail);
          supplySnapshots.push({
            itemKey,
            itemConfigId: lot.itemConfigId,
            sourceType: 'INVENTORY_EXPIRED',
            sourceKey: `${lot.id}:EXPIRED`,
            sourceReference: lot.lotNumber,
            qty: formatRationalHalfUp4(avail),
            uom: acc.baseUom,
            expectedDate: null,
            isEligible: false,
            exclusionReason: isExpiredByDate
              ? `Expired past ${lot.expiryDate}`
              : 'Lot is under expiry hold',
          });
        } else {
          quarantined = addRational(quarantined, avail);
          supplySnapshots.push({
            itemKey,
            itemConfigId: lot.itemConfigId,
            sourceType: 'INVENTORY_QUARANTINED',
            sourceKey: `${lot.id}:INELIGIBLE_AVAIL`,
            sourceReference: lot.lotNumber,
            qty: formatRationalHalfUp4(avail),
            uom: acc.baseUom,
            expectedDate: null,
            isEligible: false,
            exclusionReason: `Ineligible quality status (${lot.qualityStatus}) or active QC hold`,
          });
        }
      }
    }

    const manualForItem = manualSupplyByItem.get(itemKey) ?? [];
    for (const sup of manualForItem) {
      const factor6 = resolveUomFactor(sup.uom, acc.baseUom, invItem);
      const convertedQty = mulRational(parseDecimalToRational(sup.qty), makeRational(factor6, FACTOR_6));
      const isEligibleIncoming = sup.status === 'CONFIRMED' || sup.status === 'EXPECTED';

      supplySnapshots.push({
        itemKey,
        itemConfigId: invItem?.itemConfigId ?? null,
        sourceType: 'EXPECTED_RECEIPT_MANUAL',
        sourceKey: sup.sourceKey.trim().toUpperCase(),
        sourceReference: sup.sourceReference,
        qty: formatRationalHalfUp4(convertedQty),
        uom: acc.baseUom,
        expectedDate: sup.expectedDate,
        isEligible: isEligibleIncoming,
        exclusionReason: isEligibleIncoming ? null : `Incoming supply status ${sup.status} is ineligible`,
      });

      if (isEligibleIncoming) {
        eligibleIncoming = addRational(eligibleIncoming, convertedQty);
        earliestIncomingDate = minDate(earliestIncomingDate, sup.expectedDate);
      }
    }

    const safetyStock =
      params.includeSafetyStock && invItem?.safetyStockQty
        ? maxZero(parseDecimalToRational(invItem.safetyStockQty))
        : ZERO;

    const totalEligibleSupply = addRational(eligibleAvailable, eligibleIncoming);
    const netReq = maxZero(subRational(acc.grossQty, totalEligibleSupply));
    const projectedBalanceAfterDemand = subRational(totalEligibleSupply, acc.grossQty);
    const safetyShortfall =
      safetyStock.num > 0n
        ? maxZero(subRational(safetyStock, projectedBalanceAfterDemand))
        : ZERO;

    totalGrossSum = addRational(totalGrossSum, acc.grossQty);
    totalShortageSum = addRational(totalShortageSum, netReq);

    if (!invItem) {
      warnings.push({
        code: 'ITEM_NOT_IN_INVENTORY',
        severity: 'INFO',
        message: `Item "${acc.itemCode}" is not configured in Inventory & FIFO; eligible stock treated as 0`,
        itemKey,
      });
    }

    requirements.push({
      itemConfigId: invItem?.itemConfigId ?? null,
      itemKind: acc.itemKind,
      itemKey,
      partId: acc.partId,
      rawMaterialId: acc.rawMaterialId,
      rawMaterialSizeId: acc.rawMaterialSizeId,
      itemCodeSnapshot: acc.itemCode,
      itemNameSnapshot: acc.itemName,
      baseUom: acc.baseUom,
      grossRequirementQty: formatRationalHalfUp4(acc.grossQty),
      eligibleAvailableQty: formatRationalHalfUp4(eligibleAvailable),
      reservedQty: formatRationalHalfUp4(reserved),
      quarantinedQty: formatRationalHalfUp4(quarantined),
      rejectedQty: formatRationalHalfUp4(rejected),
      expiredQty: formatRationalHalfUp4(expired),
      eligibleIncomingQty: formatRationalHalfUp4(eligibleIncoming),
      safetyStockQty: formatRationalHalfUp4(safetyStock),
      netRequirementQty: formatRationalHalfUp4(netReq),
      shortageQty: formatRationalHalfUp4(netReq),
      recommendedProcurementQty: formatRationalHalfUp4(params.includeSafetyStock && safetyStock.num > 0n ? safetyShortfall : netReq),
      safetyStockShortfallQty: formatRationalHalfUp4(safetyShortfall),
      earliestRequiredDate: acc.earliestRequiredDate,
      earliestExpectedIncomingDate: earliestIncomingDate,
      demandCount: acc.demandKeys.size,
      explosionLineCount: acc.explosionLineCount,
      isInventoryConfigured: Boolean(invItem),
      sourceTraces: Array.from(acc.tracesByDemand.values()),
    });
  }

  const shortageItemCount = requirements.filter((r) => parseDecimalToRational(r.shortageQty).num > 0n).length;
  const warningOnlyCount = warnings.filter((w) => w.severity === 'WARNING').length;
  const hasWarnings = warningOnlyCount > 0;

  return {
    status: hasWarnings ? 'COMPLETED_WITH_WARNINGS' : 'COMPLETED',
    summary: {
      demandLineCount: params.demands.length,
      salesOrderDemandCount: params.demands.filter((d) => d.sourceType === 'SALES_ORDER').length,
      workOrderDemandCount: params.demands.filter((d) => d.sourceType === 'WORK_ORDER').length,
      explosionLineCount: explosionLines.length,
      requirementItemCount: requirements.length,
      shortageItemCount,
      warningCount: warningOnlyCount,
      totalGrossQtySum: formatRationalHalfUp4(totalGrossSum),
      totalShortageQtySum: formatRationalHalfUp4(totalShortageSum),
      unmappedDemandCount,
      missingBomCount,
      procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
      materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
    },
    warnings,
    explosionLines,
    supplySnapshots,
    requirements,
  };
}

/**
 * Compares two immutable MRP runs to highlight new shortages, resolved shortages, qty & date deltas.
 */
export function compareMrpRuns(params: {
  planId: string;
  fromRunId: string;
  fromRunNumber: number;
  toRunId: string;
  toRunNumber: number;
  fromRequirements: Array<{
    itemKey: string;
    itemCodeSnapshot: string;
    itemNameSnapshot: string;
    baseUom: string;
    grossRequirementQty: string;
    shortageQty: string;
    earliestRequiredDate: string | null;
  }>;
  toRequirements: Array<{
    itemKey: string;
    itemCodeSnapshot: string;
    itemNameSnapshot: string;
    baseUom: string;
    grossRequirementQty: string;
    shortageQty: string;
    earliestRequiredDate: string | null;
  }>;
}): MrpRunComparisonResult {
  const fromMap = new Map(params.fromRequirements.map((r) => [r.itemKey, r]));
  const toMap = new Map(params.toRequirements.map((r) => [r.itemKey, r]));
  const allKeys = Array.from(new Set([...fromMap.keys(), ...toMap.keys()])).sort();

  const items: MrpRunComparisonItemDiff[] = [];
  let newShortageCount = 0;
  let resolvedShortageCount = 0;
  let changedQuantityCount = 0;
  let changedDateCount = 0;

  for (const key of allKeys) {
    const f = fromMap.get(key);
    const t = toMap.get(key);
    const prevGross = parseDecimalToRational(f?.grossRequirementQty ?? '0');
    const currGross = parseDecimalToRational(t?.grossRequirementQty ?? '0');
    const prevShort = parseDecimalToRational(f?.shortageQty ?? '0');
    const currShort = parseDecimalToRational(t?.shortageQty ?? '0');
    const prevDate = f?.earliestRequiredDate ?? null;
    const currDate = t?.earliestRequiredDate ?? null;

    let changeType: MrpRunComparisonItemDiff['changeType'] = 'UNCHANGED';
    if (prevShort.num === 0n && currShort.num > 0n) {
      changeType = 'NEW_SHORTAGE';
      newShortageCount += 1;
    } else if (prevShort.num > 0n && currShort.num === 0n) {
      changeType = 'RESOLVED_SHORTAGE';
      resolvedShortageCount += 1;
    } else if (prevGross.num !== currGross.num || prevShort.num !== currShort.num) {
      changeType = 'QUANTITY_CHANGED';
      changedQuantityCount += 1;
    } else if (prevDate !== currDate) {
      changeType = 'DATE_CHANGED';
      changedDateCount += 1;
    }

    items.push({
      itemKey: key,
      itemCode: (t ?? f)!.itemCodeSnapshot,
      itemName: (t ?? f)!.itemNameSnapshot,
      baseUom: (t ?? f)!.baseUom,
      previousGrossQty: formatRationalHalfUp4(prevGross),
      currentGrossQty: formatRationalHalfUp4(currGross),
      grossDeltaQty: formatRationalHalfUp4(subRational(currGross, prevGross)),
      previousShortageQty: formatRationalHalfUp4(prevShort),
      currentShortageQty: formatRationalHalfUp4(currShort),
      shortageDeltaQty: formatRationalHalfUp4(subRational(currShort, prevShort)),
      previousRequiredDate: prevDate,
      currentRequiredDate: currDate,
      changeType,
    });
  }

  return {
    planId: params.planId,
    fromRunId: params.fromRunId,
    fromRunNumber: params.fromRunNumber,
    toRunId: params.toRunId,
    toRunNumber: params.toRunNumber,
    newShortageCount,
    resolvedShortageCount,
    changedQuantityCount,
    changedDateCount,
    items,
  };
}

