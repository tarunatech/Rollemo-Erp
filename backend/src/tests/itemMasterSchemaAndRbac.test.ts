import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';

describe('Item Master Phase 1 Drizzle schema & RBAC registration', () => {
  it('exports all 4 Item Master tables and relations', () => {
    const tables = [
      ['raw_materials', schema.rawMaterials],
      ['raw_material_sizes', schema.rawMaterialSizes],
      ['raw_material_suppliers', schema.rawMaterialSuppliers],
      ['parts', schema.parts],
    ] as const;

    for (const [expectedName, table] of tables) {
      const cfg = getTableConfig(table);
      assert.equal(cfg.name, expectedName);
    }

    assert.ok(schema.rawMaterialsRelations);
    assert.ok(schema.rawMaterialSizesRelations);
    assert.ok(schema.rawMaterialSuppliersRelations);
    assert.ok(schema.partsRelations);
  });

  it('enforces case-insensitive unique grade on raw_materials and unique normalized size per material', () => {
    const rmCfg = getTableConfig(schema.rawMaterials);
    const gradeIdx = rmCfg.indexes.find((i) => i.config.name === 'raw_materials_grade_lower_uq');
    assert.equal(gradeIdx?.config.unique, true);

    const sizesCfg = getTableConfig(schema.rawMaterialSizes);
    assert.ok(
      sizesCfg.uniqueConstraints.some((u) => u.name === 'raw_material_sizes_id_material_uq'),
    );
    const normSizeIdx = sizesCfg.indexes.find(
      (i) => i.config.name === 'raw_material_sizes_material_norm_uq',
    );
    assert.equal(normSizeIdx?.config.unique, true);
  });

  it('enforces vendor-or-raw-text check and composite size-material FK on raw_material_suppliers', () => {
    const supCfg = getTableConfig(schema.rawMaterialSuppliers);
    assert.ok(
      supCfg.checks.some((c) => c.name === 'raw_material_suppliers_vendor_or_text_chk'),
    );
    assert.ok(
      supCfg.checks.some((c) => c.name === 'raw_material_suppliers_verified_vendor_chk'),
    );

    const compositeFk = supCfg.foreignKeys.find(
      (fk) => fk.getName() === 'raw_material_suppliers_size_material_fk',
    );
    assert.ok(compositeFk);
    assert.deepEqual(
      compositeFk.reference().columns.map((c) => c.name),
      ['raw_material_size_id', 'raw_material_id'],
    );
    assert.deepEqual(
      compositeFk.reference().foreignColumns.map((c) => c.name),
      ['id', 'raw_material_id'],
    );
  });

  it('enforces composite size-material FK, unique part number, date, and numeric(12,4) weight on parts', () => {
    const partsCfg = getTableConfig(schema.parts);

    const partNumIdx = partsCfg.indexes.find((i) => i.config.name === 'parts_part_number_lower_uq');
    assert.equal(partNumIdx?.config.unique, true);

    const partNumberCol = partsCfg.columns.find((c) => c.name === 'part_number');
    assert.equal(partNumberCol?.dataType, 'string');
    assert.equal(partNumberCol?.notNull, true);

    const revCol = partsCfg.columns.find((c) => c.name === 'drawing_revision');
    assert.equal(revCol?.dataType, 'string');

    const revDateCol = partsCfg.columns.find((c) => c.name === 'drawing_revision_date');
    assert.equal(revDateCol?.columnType, 'PgDateString');

    const weightCol = partsCfg.columns.find((c) => c.name === 'weight_per_piece_kg');
    assert.equal(weightCol?.columnType, 'PgNumeric');
    assert.equal(weightCol?.notNull, false);

    assert.ok(partsCfg.checks.some((c) => c.name === 'parts_weight_pos_chk'));
    assert.ok(partsCfg.checks.some((c) => c.name === 'parts_manufactured_fields_chk'));

    const compositeFk = partsCfg.foreignKeys.find(
      (fk) => fk.getName() === 'parts_size_material_fk',
    );
    assert.ok(compositeFk);
    assert.deepEqual(
      compositeFk.reference().columns.map((c) => c.name),
      ['raw_material_size_id', 'raw_material_id'],
    );
    assert.deepEqual(
      compositeFk.reference().foreignColumns.map((c) => c.name),
      ['id', 'raw_material_id'],
    );
  });

  it('registers all 7 item_master permissions without duplicates and preserves SUPER_ADMIN wildcard', () => {
    const keys = INITIAL_PERMISSIONS.map((p) => p.key);
    assert.equal(new Set(keys).size, keys.length);

    const expectedItemMasterKeys = [
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
      'item_master.raw_materials.update',
      'item_master.parts.view',
      'item_master.parts.create',
      'item_master.parts.update',
      'item_master.master_data.import',
    ];

    for (const key of expectedItemMasterKeys) {
      assert.ok(keys.includes(key), `Missing RBAC permission: ${key}`);
    }

    const superAdmin = INITIAL_ROLES.find((r) => r.code === 'SUPER_ADMIN');
    assert.equal(superAdmin?.permissionKeys, '*');
  });
});
