import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { partItemTypeEnum, supplierMatchStatusEnum } from './enums.js';
import { users } from './users.schema.js';
import { vendors } from './vendors.schema.js';

export const rawMaterials = pgTable(
  'raw_materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    materialGrade: varchar('material_grade', { length: 120 }).notNull(),
    materialNumber: varchar('material_number', { length: 64 }),
    description: text('description'),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('raw_materials_grade_lower_uq').on(sql`lower(btrim(${table.materialGrade}))`),
    check('raw_materials_grade_nonempty_chk', sql`char_length(btrim(${table.materialGrade})) > 0`),
    index('raw_materials_material_number_idx').on(table.materialNumber),
    index('raw_materials_is_active_idx').on(table.isActive),
  ],
);

export const rawMaterialSizes = pgTable(
  'raw_material_sizes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rawMaterialId: uuid('raw_material_id')
      .notNull()
      .references(() => rawMaterials.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    sizeLabel: varchar('size_label', { length: 80 }).notNull(),
    normalizedSize: varchar('normalized_size', { length: 80 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('raw_material_sizes_id_material_uq').on(table.id, table.rawMaterialId),
    uniqueIndex('raw_material_sizes_material_norm_uq').on(
      table.rawMaterialId,
      sql`lower(btrim(${table.normalizedSize}))`,
    ),
    check('raw_material_sizes_label_nonempty_chk', sql`char_length(btrim(${table.sizeLabel})) > 0`),
    check(
      'raw_material_sizes_norm_nonempty_chk',
      sql`char_length(btrim(${table.normalizedSize})) > 0`,
    ),
    index('raw_material_sizes_raw_material_idx').on(table.rawMaterialId),
    index('raw_material_sizes_is_active_idx').on(table.isActive),
  ],
);

export const rawMaterialSuppliers = pgTable(
  'raw_material_suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rawMaterialId: uuid('raw_material_id')
      .notNull()
      .references(() => rawMaterials.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rawMaterialSizeId: uuid('raw_material_size_id').references(() => rawMaterialSizes.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawSupplierText: text('raw_supplier_text'),
    matchStatus: supplierMatchStatusEnum('match_status').default('VERIFIED').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'raw_material_suppliers_size_material_fk',
      columns: [table.rawMaterialSizeId, table.rawMaterialId],
      foreignColumns: [rawMaterialSizes.id, rawMaterialSizes.rawMaterialId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'raw_material_suppliers_vendor_or_text_chk',
      sql`${table.vendorId} IS NOT NULL OR (${table.rawSupplierText} IS NOT NULL AND char_length(btrim(${table.rawSupplierText})) > 0)`,
    ),
    check(
      'raw_material_suppliers_verified_vendor_chk',
      sql`${table.matchStatus} <> 'VERIFIED' OR ${table.vendorId} IS NOT NULL`,
    ),
    index('raw_material_suppliers_material_idx').on(table.rawMaterialId),
    index('raw_material_suppliers_size_idx').on(table.rawMaterialSizeId),
    index('raw_material_suppliers_vendor_idx').on(table.vendorId),
    index('raw_material_suppliers_status_idx').on(table.matchStatus),
    index('raw_material_suppliers_is_active_idx').on(table.isActive),
  ],
);

export const parts = pgTable(
  'parts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    serialNumber: varchar('serial_number', { length: 40 }),
    partNumber: varchar('part_number', { length: 120 }).notNull(),
    drawingRevision: varchar('drawing_revision', { length: 32 }),
    drawingRevisionDate: date('drawing_revision_date'),
    codeNumber: varchar('code_number', { length: 64 }),
    partDescription: varchar('part_description', { length: 255 }).notNull(),
    itemType: partItemTypeEnum('item_type').default('MANUFACTURED').notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    rawMaterialId: uuid('raw_material_id').references(() => rawMaterials.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialSizeId: uuid('raw_material_size_id').references(() => rawMaterialSizes.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    weightPerPieceKg: numeric('weight_per_piece_kg', { precision: 12, scale: 4 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('parts_part_number_lower_uq').on(sql`lower(btrim(${table.partNumber}))`),
    foreignKey({
      name: 'parts_size_material_fk',
      columns: [table.rawMaterialSizeId, table.rawMaterialId],
      foreignColumns: [rawMaterialSizes.id, rawMaterialSizes.rawMaterialId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('parts_part_number_nonempty_chk', sql`char_length(btrim(${table.partNumber})) > 0`),
    check('parts_description_nonempty_chk', sql`char_length(btrim(${table.partDescription})) > 0`),
    check('parts_uom_nonempty_chk', sql`char_length(btrim(${table.uom})) > 0`),
    check(
      'parts_material_pair_chk',
      sql`(${table.rawMaterialId} IS NULL AND ${table.rawMaterialSizeId} IS NULL) OR (${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL)`,
    ),
    check(
      'parts_manufactured_fields_chk',
      sql`${table.itemType} <> 'MANUFACTURED' OR (${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL AND ${table.weightPerPieceKg} IS NOT NULL AND ${table.weightPerPieceKg} > 0)`,
    ),
    check(
      'parts_weight_pos_chk',
      sql`${table.weightPerPieceKg} IS NULL OR ${table.weightPerPieceKg} > 0`,
    ),
    index('parts_item_type_idx').on(table.itemType),
    index('parts_raw_material_idx').on(table.rawMaterialId),
    index('parts_raw_material_size_idx').on(table.rawMaterialSizeId),
    index('parts_drawing_revision_idx').on(table.drawingRevision),
    index('parts_code_number_idx').on(table.codeNumber),
    index('parts_is_active_idx').on(table.isActive),
  ],
);
