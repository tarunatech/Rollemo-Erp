import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import {
  parts,
  rawMaterials,
  rawMaterialSizes,
  rawMaterialSuppliers,
  vendors,
} from '../../../database/schema/index.js';
import { escapeLikePattern } from '../itemMaster.utils.js';

export interface ExistingRawMaterialRow {
  id: string;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  isActive: boolean;
}

export interface ExistingRawMaterialSizeRow {
  id: string;
  rawMaterialId: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
}

export interface ExistingRawMaterialSupplierRow {
  id: string;
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  vendorId: string | null;
  rawSupplierText: string | null;
  matchStatus: 'VERIFIED' | 'NEEDS_REVIEW';
  isActive: boolean;
}

export interface ExistingPartRow {
  id: string;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  weightPerPieceKg: string | null;
  isActive: boolean;
}

export interface ExistingVendorMatchRow {
  id: string;
  vendorCode: string;
  displayName: string;
  legalName: string;
  gstin: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ItemMasterImportReadRepositoryContract {
  findMaterialsForMatching(
    normalizedGrades: readonly string[],
    prefixTokens: readonly string[],
    db?: DbExecutor,
  ): Promise<ExistingRawMaterialRow[]>;
  findSizesByMaterialIds(
    materialIds: readonly string[],
    db?: DbExecutor,
  ): Promise<ExistingRawMaterialSizeRow[]>;
  findActiveSuppliersByMaterialIds(
    materialIds: readonly string[],
    db?: DbExecutor,
  ): Promise<ExistingRawMaterialSupplierRow[]>;
  findPartsByNormalizedPartNumbers(
    normalizedPartNumbers: readonly string[],
    db?: DbExecutor,
  ): Promise<ExistingPartRow[]>;
  findActiveVendorsByGstinsOrNames(
    input: { gstins: readonly string[]; names: readonly string[] },
    db?: DbExecutor,
  ): Promise<ExistingVendorMatchRow[]>;
}

/**
 * Strictly read-only, targeted repository used during Stage 3.2 import preview.
 * Avoids full-table scans on parts and vendors by querying only workbook-relevant keys.
 */
export function createItemMasterImportReadRepository(): ItemMasterImportReadRepositoryContract {
  return {
    async findMaterialsForMatching(normalizedGrades, prefixTokens, db = getDb()) {
      const predicates = [];

      if (normalizedGrades.length > 0) {
        predicates.push(
          sql`lower(btrim(${rawMaterials.materialGrade})) IN (${sql.join(
            normalizedGrades.map((g) => sql`${g}`),
            sql`, `,
          )})`,
        );
      }

      for (const token of prefixTokens) {
        if (token.length > 0) {
          predicates.push(
            ilike(rawMaterials.materialGrade, `${escapeLikePattern(token)}%`),
          );
        }
      }

      if (predicates.length === 0) return [];

      return db
        .select({
          id: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          materialNumber: rawMaterials.materialNumber,
          description: rawMaterials.description,
          isActive: rawMaterials.isActive,
        })
        .from(rawMaterials)
        .where(or(...predicates));
    },

    async findSizesByMaterialIds(materialIds, db = getDb()) {
      if (materialIds.length === 0) return [];
      return db
        .select({
          id: rawMaterialSizes.id,
          rawMaterialId: rawMaterialSizes.rawMaterialId,
          sizeLabel: rawMaterialSizes.sizeLabel,
          normalizedSize: rawMaterialSizes.normalizedSize,
          isActive: rawMaterialSizes.isActive,
        })
        .from(rawMaterialSizes)
        .where(inArray(rawMaterialSizes.rawMaterialId, [...materialIds]));
    },

    async findActiveSuppliersByMaterialIds(materialIds, db = getDb()) {
      if (materialIds.length === 0) return [];
      return db
        .select({
          id: rawMaterialSuppliers.id,
          rawMaterialId: rawMaterialSuppliers.rawMaterialId,
          rawMaterialSizeId: rawMaterialSuppliers.rawMaterialSizeId,
          vendorId: rawMaterialSuppliers.vendorId,
          rawSupplierText: rawMaterialSuppliers.rawSupplierText,
          matchStatus: rawMaterialSuppliers.matchStatus,
          isActive: rawMaterialSuppliers.isActive,
        })
        .from(rawMaterialSuppliers)
        .where(
          and(
            eq(rawMaterialSuppliers.isActive, true),
            inArray(rawMaterialSuppliers.rawMaterialId, [...materialIds]),
          ),
        );
    },

    async findPartsByNormalizedPartNumbers(normalizedPartNumbers, db = getDb()) {
      if (normalizedPartNumbers.length === 0) return [];
      return db
        .select({
          id: parts.id,
          partNumber: parts.partNumber,
          drawingRevision: parts.drawingRevision,
          drawingRevisionDate: parts.drawingRevisionDate,
          codeNumber: parts.codeNumber,
          partDescription: parts.partDescription,
          rawMaterialId: parts.rawMaterialId,
          rawMaterialSizeId: parts.rawMaterialSizeId,
          weightPerPieceKg: parts.weightPerPieceKg,
          isActive: parts.isActive,
        })
        .from(parts)
        .where(
          sql`lower(btrim(${parts.partNumber})) IN (${sql.join(
            normalizedPartNumbers.map((p) => sql`${p}`),
            sql`, `,
          )})`,
        );
    },

    async findActiveVendorsByGstinsOrNames(input, db = getDb()) {
      const predicates = [];

      if (input.gstins.length > 0) {
        predicates.push(
          sql`lower(${vendors.gstin}) IN (${sql.join(
            input.gstins.map((g) => sql`${g.toLowerCase()}`),
            sql`, `,
          )})`,
        );
      }

      if (input.names.length > 0) {
        const nameSql = sql.join(
          input.names.map((n) => sql`${n}`),
          sql`, `,
        );
        predicates.push(sql`lower(btrim(${vendors.displayName})) IN (${nameSql})`);
        predicates.push(sql`lower(btrim(${vendors.legalName})) IN (${nameSql})`);
      }

      if (predicates.length === 0) return [];

      return db
        .select({
          id: vendors.id,
          vendorCode: vendors.vendorCode,
          displayName: vendors.displayName,
          legalName: vendors.legalName,
          gstin: vendors.gstin,
          status: vendors.status,
        })
        .from(vendors)
        .where(and(eq(vendors.status, 'ACTIVE'), or(...predicates)));
    },
  };
}

export const itemMasterImportReadRepository = createItemMasterImportReadRepository();
