import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  bomComponentTypeEnum,
  bomMakeBuyEnum,
  bomRevisionStatusEnum,
} from './enums.js';
import { parts, rawMaterialSizes, rawMaterials } from './itemMaster.schema.js';
import { users } from './users.schema.js';

export const bomHeaders = pgTable(
  'bom_headers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bomNumber: varchar('bom_number', { length: 40 }).notNull(),
    parentPartId: uuid('parent_part_id')
      .notNull()
      .references(() => parts.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    description: text('description'),
    activeRevisionId: uuid('active_revision_id').references(
      (): AnyPgColumn => bomRevisions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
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
    uniqueIndex('bom_headers_number_uq').on(table.bomNumber),
    uniqueIndex('bom_headers_parent_part_uq').on(table.parentPartId),
    foreignKey({
      name: 'bom_headers_active_revision_fk',
      columns: [table.activeRevisionId, table.id],
      foreignColumns: [bomRevisions.id, bomRevisions.bomId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('bom_headers_number_nonempty_chk', sql`char_length(btrim(${table.bomNumber})) > 0`),
    index('bom_headers_active_revision_idx').on(table.activeRevisionId),
    index('bom_headers_is_active_idx').on(table.isActive),
  ],
);

export const bomRevisions = pgTable(
  'bom_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bomId: uuid('bom_id')
      .notNull()
      .references((): AnyPgColumn => bomHeaders.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    revisionNumber: integer('revision_number').notNull(),
    status: bomRevisionStatusEnum('status').default('DRAFT').notNull(),
    effectiveFrom: date('effective_from'),
    notes: text('notes'),
    activatedBy: uuid('activated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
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
    unique('bom_revisions_id_bom_uq').on(table.id, table.bomId),
    uniqueIndex('bom_revisions_bom_rev_uq').on(table.bomId, table.revisionNumber),
    uniqueIndex('bom_revisions_one_active_uq')
      .on(table.bomId)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('bom_revisions_rev_num_chk', sql`${table.revisionNumber} >= 1`),
    check(
      'bom_revisions_active_meta_chk',
      sql`${table.status} <> 'ACTIVE' OR (${table.activatedAt} IS NOT NULL AND ${table.activatedBy} IS NOT NULL)`,
    ),
    index('bom_revisions_bom_status_idx').on(table.bomId, table.status),
  ],
);

export const bomLines = pgTable(
  'bom_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bomRevisionId: uuid('bom_revision_id')
      .notNull()
      .references(() => bomRevisions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    lineNumber: integer('line_number').notNull(),
    componentType: bomComponentTypeEnum('component_type').notNull(),
    componentPartId: uuid('component_part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialId: uuid('raw_material_id').references(() => rawMaterials.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialSizeId: uuid('raw_material_size_id').references(() => rawMaterialSizes.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    quantityPerParent: numeric('quantity_per_parent', { precision: 14, scale: 4 }).notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    scrapPct: numeric('scrap_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    makeBuy: bomMakeBuyEnum('make_buy').notNull(),
    notes: text('notes'),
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
    uniqueIndex('bom_lines_rev_line_num_uq').on(table.bomRevisionId, table.lineNumber),
    foreignKey({
      name: 'bom_lines_size_material_fk',
      columns: [table.rawMaterialSizeId, table.rawMaterialId],
      foreignColumns: [rawMaterialSizes.id, rawMaterialSizes.rawMaterialId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('bom_lines_line_num_chk', sql`${table.lineNumber} >= 1`),
    check('bom_lines_qty_pos_chk', sql`${table.quantityPerParent} > 0`),
    check('bom_lines_scrap_range_chk', sql`${table.scrapPct} >= 0 AND ${table.scrapPct} <= 100`),
    check('bom_lines_uom_nonempty_chk', sql`char_length(btrim(${table.uom})) > 0`),
    check(
      'bom_lines_component_xor_chk',
      sql`(${table.componentType} = 'PART' AND ${table.componentPartId} IS NOT NULL AND ${table.rawMaterialId} IS NULL AND ${table.rawMaterialSizeId} IS NULL) OR (${table.componentType} = 'RAW_MATERIAL_SIZE' AND ${table.componentPartId} IS NULL AND ${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL)`,
    ),
    index('bom_lines_revision_idx').on(table.bomRevisionId),
    index('bom_lines_component_part_idx').on(table.componentPartId),
    index('bom_lines_raw_material_size_idx').on(table.rawMaterialSizeId),
  ],
);
