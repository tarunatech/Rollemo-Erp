import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import {
  bomHeaders,
  bomLines,
  bomRevisions,
  parts,
} from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';
import { createPartsRepository } from '../modules/item-master/parts/parts.repository.js';

describe('BOM Phase 2 — Schema, Migration 0013 & RBAC Foundation', () => {
  it('extends parts with itemType (default MANUFACTURED), uom (default NOS), and nullable raw material fields', () => {
    const cfg = getTableConfig(parts);
    const colNames = cfg.columns.map((c) => c.name);
    assert.ok(colNames.includes('item_type'));
    assert.ok(colNames.includes('uom'));

    const rawMatCol = cfg.columns.find((c) => c.name === 'raw_material_id');
    const rawSizeCol = cfg.columns.find((c) => c.name === 'raw_material_size_id');
    const weightCol = cfg.columns.find((c) => c.name === 'weight_per_piece_kg');
    assert.equal(rawMatCol?.notNull, false);
    assert.equal(rawSizeCol?.notNull, false);
    assert.equal(weightCol?.notNull, false);

    const checkNames = cfg.checks.map((c) => c.name);
    assert.ok(checkNames.includes('parts_material_pair_chk'));
    assert.ok(checkNames.includes('parts_manufactured_fields_chk'));
    assert.ok(checkNames.includes('parts_weight_pos_chk'));
    assert.ok(checkNames.includes('parts_uom_nonempty_chk'));
  });

  it('defines bom_headers, bom_revisions, and bom_lines with required constraints and composite FKs', () => {
    const headerCfg = getTableConfig(bomHeaders);
    const revCfg = getTableConfig(bomRevisions);
    const lineCfg = getTableConfig(bomLines);

    assert.equal(headerCfg.name, 'bom_headers');
    assert.equal(revCfg.name, 'bom_revisions');
    assert.equal(lineCfg.name, 'bom_lines');

    assert.ok(headerCfg.indexes.some((i) => i.config.name === 'bom_headers_number_uq' && i.config.unique));
    assert.ok(headerCfg.indexes.some((i) => i.config.name === 'bom_headers_parent_part_uq' && i.config.unique));
    assert.ok(headerCfg.foreignKeys.some((fk) => fk.getName() === 'bom_headers_active_revision_fk'));

    assert.ok(revCfg.uniqueConstraints.some((u) => u.name === 'bom_revisions_id_bom_uq'));
    assert.ok(revCfg.indexes.some((i) => i.config.name === 'bom_revisions_bom_rev_uq' && i.config.unique));
    assert.ok(revCfg.indexes.some((i) => i.config.name === 'bom_revisions_one_active_uq' && i.config.unique));

    assert.ok(lineCfg.indexes.some((i) => i.config.name === 'bom_lines_rev_line_num_uq' && i.config.unique));
    assert.ok(lineCfg.foreignKeys.some((fk) => fk.getName() === 'bom_lines_size_material_fk'));
    assert.ok(lineCfg.checks.some((c) => c.name === 'bom_lines_component_xor_chk'));
    assert.ok(lineCfg.checks.some((c) => c.name === 'bom_lines_qty_pos_chk'));
    assert.ok(lineCfg.checks.some((c) => c.name === 'bom_lines_scrap_range_chk'));
  });

  it('registers the 6 BOM RBAC permissions without a hard-delete permission and seeds BOM sequence', () => {
    const bomPerms = INITIAL_PERMISSIONS.filter((p) => p.module === 'bom').map((p) => p.key);
    assert.deepEqual(bomPerms, [
      'bom.header.view',
      'bom.header.create',
      'bom.header.update',
      'bom.header.deactivate',
      'bom.revision.create',
      'bom.revision.activate',
    ]);

    const prodMgr = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
    assert.ok(Array.isArray(prodMgr?.permissionKeys));
    assert.ok((prodMgr?.permissionKeys as readonly string[]).includes('bom.header.view'));
    assert.ok((prodMgr?.permissionKeys as readonly string[]).includes('bom.header.deactivate'));
    assert.ok((prodMgr?.permissionKeys as readonly string[]).includes('bom.revision.activate'));

    const bomSeq = DEFAULT_DOCUMENT_SEQUENCES.find((s) => s.documentType === 'BOM');
    assert.deepEqual(bomSeq, {
      documentType: 'BOM',
      prefix: 'BOM',
      padding: 6,
      resetCycle: 'CALENDAR_YEAR',
    });
  });

  it('migration 0013 and 0014 exist and define deferred consistency & immutability triggers', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'src/database/migrations/0013_bom_management.sql',
    );
    const sqlText = fs.readFileSync(sqlPath, 'utf8');
    assert.ok(!sqlText.includes('sales_order_'));
    assert.ok(sqlText.includes('trg_guard_bom_header_no_delete'));
    assert.ok(sqlText.includes('trg_guard_bom_revision_immutability'));
    assert.ok(sqlText.includes('trg_guard_bom_line_immutability'));

    const sql0014Path = path.resolve(
      process.cwd(),
      'src/database/migrations/0014_bom_active_revision_deferred.sql',
    );
    const sql0014Text = fs.readFileSync(sql0014Path, 'utf8');
    assert.ok(sql0014Text.includes('DEFERRABLE INITIALLY DEFERRED'));
    assert.ok(sql0014Text.includes('trg_check_bom_header_active_revision_deferred'));
    assert.ok(sql0014Text.includes('trg_check_bom_revision_active_pointer_deferred'));
  });

  it('partsRepository uses leftJoin and maps nullable raw material fields for ASSEMBLY and BOUGHT_OUT parts', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const mockRows = [
      {
        id: 'p-mfg',
        serialNumber: '001',
        partNumber: 'MFG-001',
        drawingRevision: '01',
        drawingRevisionDate: '2026-01-01',
        codeNumber: '101',
        partDescription: 'Manufactured Shaft',
        weightPerPieceKg: '0.5000',
        isActive: true,
        rawMaterialId: 'rm-1',
        materialGrade: 'EN1A',
        materialNumber: '1.0715',
        materialIsActive: true,
        rawMaterialSizeId: 'sz-1',
        sizeLabel: 'Ø10.00',
        sizeIsActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'p-asm',
        serialNumber: null,
        partNumber: 'ASM-001',
        drawingRevision: 'A',
        drawingRevisionDate: null,
        codeNumber: null,
        partDescription: 'Main Assembly',
        weightPerPieceKg: null,
        isActive: true,
        rawMaterialId: null,
        materialGrade: null,
        materialNumber: null,
        materialIsActive: null,
        rawMaterialSizeId: null,
        sizeLabel: null,
        sizeIsActive: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'p-bo',
        serialNumber: null,
        partNumber: 'BO-001',
        drawingRevision: null,
        drawingRevisionDate: null,
        codeNumber: null,
        partDescription: 'Bought-out Bearing',
        weightPerPieceKg: null,
        isActive: true,
        rawMaterialId: null,
        materialGrade: null,
        materialNumber: null,
        materialIsActive: null,
        rawMaterialSizeId: null,
        sizeLabel: null,
        sizeIsActive: null,
        createdAt: now,
        updatedAt: now,
      },
    ];

    let callIndex = 0;
    let leftJoinCalls = 0;
    let innerJoinCalls = 0;

    const makeChain = (result: unknown) => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        leftJoin: () => {
          leftJoinCalls += 1;
          return chain;
        },
        innerJoin: () => {
          innerJoinCalls += 1;
          return chain;
        },
        where: () => chain,
        orderBy: () => chain,
        limit: () => chain,
        offset: () => Promise.resolve(result),
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
      return chain;
    };

    const mockDb = {
      select: () => {
        callIndex += 1;
        if (callIndex === 1) return makeChain(mockRows);
        if (callIndex === 2) return makeChain([{ count: 3 }]);
        return makeChain([mockRows[1]]);
      },
    } as unknown as Parameters<ReturnType<typeof createPartsRepository>['list']>[1];

    const repo = createPartsRepository();
    const listed = await repo.list(
      { page: 1, limit: 25, isActive: true, sortBy: 'partNumber', sortOrder: 'asc' },
      mockDb,
    );

    assert.equal(innerJoinCalls, 0);
    assert.ok(leftJoinCalls >= 3);
    assert.equal(listed.items.length, 3);
    assert.equal(listed.meta.total, 3);
    assert.equal(listed.items[0]!.rawMaterial?.materialGrade, 'EN1A');
    assert.equal(listed.items[1]!.rawMaterial, null);
    assert.equal(listed.items[1]!.rawMaterialSize, null);
    assert.equal(listed.items[2]!.rawMaterial, null);
    assert.equal(listed.items[2]!.weightPerPieceKg, null);

    const detail = await repo.findDetailsById('p-asm', mockDb);
    assert.ok(detail);
    assert.equal(detail.partNumber, 'ASM-001');
    assert.equal(detail.rawMaterial, null);
    assert.equal(detail.rawMaterialSize, null);
  });
});
