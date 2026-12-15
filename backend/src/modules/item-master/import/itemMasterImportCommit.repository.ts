import { eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import {
  parts,
  rawMaterials,
  rawMaterialSizes,
  rawMaterialSuppliers,
} from '../../../database/schema/index.js';
import type { PartRecord } from '../parts/parts.repository.js';
import type { RawMaterialRecord } from '../raw-materials/rawMaterials.repository.js';
import type { RawMaterialSizeRecord } from '../raw-materials/rawMaterialSizes.repository.js';
import type { RawMaterialSupplierRecord } from '../raw-materials/rawMaterialSuppliers.repository.js';

export interface ItemMasterImportCommitRepositoryContract {
  insertRawMaterial(
    input: {
      materialGrade: string;
      materialNumber: string | null;
      description: string | null;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialRecord>;
  findRawMaterialByIdForUpdate(
    id: string,
    db?: DbExecutor,
  ): Promise<RawMaterialRecord | null>;
  updateRawMaterial(
    id: string,
    input: {
      materialNumber?: string | null;
      description?: string | null;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialRecord | null>;

  insertRawMaterialSize(
    input: {
      rawMaterialId: string;
      sizeLabel: string;
      normalizedSize: string;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord>;
  findSizeByIdForUpdate(
    id: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;
  updateRawMaterialSize(
    id: string,
    input: {
      sizeLabel?: string;
      normalizedSize?: string;
      isActive?: boolean;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;

  insertRawMaterialSupplier(
    input: {
      rawMaterialId: string;
      rawMaterialSizeId: null;
      vendorId: string | null;
      rawSupplierText: string | null;
      matchStatus: 'VERIFIED' | 'NEEDS_REVIEW';
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord>;
  findSupplierByIdForUpdate(
    id: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord | null>;
  updateRawMaterialSupplier(
    id: string,
    input: {
      vendorId?: string | null;
      rawSupplierText?: string | null;
      matchStatus?: 'VERIFIED' | 'NEEDS_REVIEW';
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord | null>;

  insertPart(
    input: {
      serialNumber: string | null;
      partNumber: string;
      drawingRevision: string | null;
      drawingRevisionDate: string | null;
      codeNumber: string | null;
      partDescription: string;
      rawMaterialId: string;
      rawMaterialSizeId: string;
      weightPerPieceKg: string;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<PartRecord>;
  findPartByIdForUpdate(id: string, db?: DbExecutor): Promise<PartRecord | null>;
  updatePart(
    id: string,
    input: {
      serialNumber?: string | null;
      drawingRevision?: string | null;
      drawingRevisionDate?: string | null;
      codeNumber?: string | null;
      partDescription?: string;
      rawMaterialId?: string;
      rawMaterialSizeId?: string;
      weightPerPieceKg?: string;
      actorUserId: string;
    },
    db?: DbExecutor,
  ): Promise<PartRecord | null>;
}

export function createItemMasterImportCommitRepository(): ItemMasterImportCommitRepositoryContract {
  return {
    async insertRawMaterial(input, db = getDb()) {
      const [created] = await db
        .insert(rawMaterials)
        .values({
          materialGrade: input.materialGrade,
          materialNumber: input.materialNumber,
          description: input.description,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
        })
        .returning();
      return created!;
    },

    async findRawMaterialByIdForUpdate(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterials)
        .where(eq(rawMaterials.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async updateRawMaterial(id, input, db = getDb()) {
      const payload: Record<string, unknown> = {
        updatedBy: input.actorUserId,
        updatedAt: new Date(),
      };
      if (input.materialNumber !== undefined) payload.materialNumber = input.materialNumber;
      if (input.description !== undefined) payload.description = input.description;

      const [updated] = await db
        .update(rawMaterials)
        .set(payload)
        .where(eq(rawMaterials.id, id))
        .returning();
      return updated ?? null;
    },

    async insertRawMaterialSize(input, db = getDb()) {
      const [created] = await db
        .insert(rawMaterialSizes)
        .values({
          rawMaterialId: input.rawMaterialId,
          sizeLabel: input.sizeLabel,
          normalizedSize: input.normalizedSize,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
        })
        .returning();
      return created!;
    },

    async findSizeByIdForUpdate(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterialSizes)
        .where(eq(rawMaterialSizes.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async updateRawMaterialSize(id, input, db = getDb()) {
      const payload: Record<string, unknown> = {
        updatedBy: input.actorUserId,
        updatedAt: new Date(),
      };
      if (input.sizeLabel !== undefined) payload.sizeLabel = input.sizeLabel;
      if (input.normalizedSize !== undefined) payload.normalizedSize = input.normalizedSize;
      if (input.isActive !== undefined) payload.isActive = input.isActive;

      const [updated] = await db
        .update(rawMaterialSizes)
        .set(payload)
        .where(eq(rawMaterialSizes.id, id))
        .returning();
      return updated ?? null;
    },

    async insertRawMaterialSupplier(input, db = getDb()) {
      const [created] = await db
        .insert(rawMaterialSuppliers)
        .values({
          rawMaterialId: input.rawMaterialId,
          rawMaterialSizeId: null,
          vendorId: input.vendorId,
          rawSupplierText: input.rawSupplierText,
          matchStatus: input.matchStatus,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
        })
        .returning();
      return created!;
    },

    async findSupplierByIdForUpdate(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterialSuppliers)
        .where(eq(rawMaterialSuppliers.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async updateRawMaterialSupplier(id, input, db = getDb()) {
      const payload: Record<string, unknown> = {
        updatedBy: input.actorUserId,
        updatedAt: new Date(),
      };
      if (input.vendorId !== undefined) payload.vendorId = input.vendorId;
      if (input.rawSupplierText !== undefined) payload.rawSupplierText = input.rawSupplierText;
      if (input.matchStatus !== undefined) payload.matchStatus = input.matchStatus;

      const [updated] = await db
        .update(rawMaterialSuppliers)
        .set(payload)
        .where(eq(rawMaterialSuppliers.id, id))
        .returning();
      return updated ?? null;
    },

    async insertPart(input, db = getDb()) {
      const [created] = await db
        .insert(parts)
        .values({
          serialNumber: input.serialNumber,
          partNumber: input.partNumber,
          drawingRevision: input.drawingRevision,
          drawingRevisionDate: input.drawingRevisionDate,
          codeNumber: input.codeNumber,
          partDescription: input.partDescription,
          rawMaterialId: input.rawMaterialId,
          rawMaterialSizeId: input.rawMaterialSizeId,
          weightPerPieceKg: input.weightPerPieceKg,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
        })
        .returning();
      return created!;
    },

    async findPartByIdForUpdate(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(parts)
        .where(eq(parts.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async updatePart(id, input, db = getDb()) {
      const payload: Record<string, unknown> = {
        updatedBy: input.actorUserId,
        updatedAt: new Date(),
      };
      if (input.serialNumber !== undefined) payload.serialNumber = input.serialNumber;
      if (input.drawingRevision !== undefined) payload.drawingRevision = input.drawingRevision;
      if (input.drawingRevisionDate !== undefined) {
        payload.drawingRevisionDate = input.drawingRevisionDate;
      }
      if (input.codeNumber !== undefined) payload.codeNumber = input.codeNumber;
      if (input.partDescription !== undefined) payload.partDescription = input.partDescription;
      if (input.rawMaterialId !== undefined) payload.rawMaterialId = input.rawMaterialId;
      if (input.rawMaterialSizeId !== undefined) {
        payload.rawMaterialSizeId = input.rawMaterialSizeId;
      }
      if (input.weightPerPieceKg !== undefined) payload.weightPerPieceKg = input.weightPerPieceKg;

      const [updated] = await db
        .update(parts)
        .set(payload)
        .where(eq(parts.id, id))
        .returning();
      return updated ?? null;
    },
  };
}

export const itemMasterImportCommitRepository = createItemMasterImportCommitRepository();
