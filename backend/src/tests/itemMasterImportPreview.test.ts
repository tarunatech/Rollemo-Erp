import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import cookieParser from 'cookie-parser';
import express from 'express';
import { authConfig } from '../config/auth.config.js';
import { createCsrfMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { issueCsrfToken } from '../modules/auth/csrf.service.js';
import { createImportPreviewStore } from '../modules/item-master/import/importPreviewStore.js';
import { createItemMasterImportController } from '../modules/item-master/import/itemMasterImport.controller.js';
import type { ItemMasterImportReadRepositoryContract } from '../modules/item-master/import/itemMasterImport.repository.js';
import { createItemMasterImportRoutes } from '../modules/item-master/import/itemMasterImport.routes.js';
import {
  createItemMasterImportPreviewService,
  type FullImportPreviewData,
} from '../modules/item-master/import/itemMasterImportPreview.service.js';
import { readXlsxWorkbook } from '../modules/item-master/import/xlsxWorkbookReader.js';
import { ApiError } from '../utils/ApiError.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files: Array<{ name: string; content: string | Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const rawBuf = typeof f.content === 'string' ? Buffer.from(f.content, 'utf8') : f.content;
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildXlsx(
  sheets: Array<{
    name: string;
    merges?: string[];
    cells: Array<{ ref: string; value: string; type?: 's' | 'n' | 'd' | 'inlineStr'; style?: number }>;
  }>,
  stylesXml = `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="00"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
): Buffer {
  const sharedStrings: string[] = [];
  const ssMap = new Map<string, number>();
  const intern = (v: string) => {
    if (!ssMap.has(v)) {
      ssMap.set(v, sharedStrings.length);
      sharedStrings.push(v);
    }
    return ssMap.get(v)!;
  };

  const files: Array<{ name: string; content: string }> = [];

  const sheetEntries = sheets.map((sh, idx) => {
    const id = idx + 1;
    const rowsMap = new Map<number, string[]>();
    for (const c of sh.cells) {
      const m = /^([A-Z]+)(\d+)$/.exec(c.ref)!;
      const rNum = Number.parseInt(m[2]!, 10);
      if (!rowsMap.has(rNum)) rowsMap.set(rNum, []);
      const t = c.type ?? 's';
      const sAttr = c.style !== undefined ? ` s="${c.style}"` : '';
      let cellXml = '';
      if (t === 's') {
        const ssIdx = intern(c.value);
        cellXml = `<c r="${c.ref}" t="s"${sAttr}><v>${ssIdx}</v></c>`;
      } else if (t === 'inlineStr') {
        cellXml = `<c r="${c.ref}" t="inlineStr"${sAttr}><is><t>${xmlEscape(c.value)}</t></is></c>`;
      } else {
        cellXml = `<c r="${c.ref}" t="${t}"${sAttr}><v>${xmlEscape(c.value)}</v></c>`;
      }
      rowsMap.get(rNum)!.push(cellXml);
    }

    const rowsXml = Array.from(rowsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([rNum, cells]) => `<row r="${rNum}">${cells.join('')}</row>`)
      .join('');

    const mergesXml =
      sh.merges && sh.merges.length > 0
        ? `<mergeCells count="${sh.merges.length}">${sh.merges
            .map((ref) => `<mergeCell ref="${ref}"/>`)
            .join('')}</mergeCells>`
        : '';

    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData>${mergesXml}</worksheet>`;
    files.push({ name: `xl/worksheets/sheet${id}.xml`, content: sheetXml });

    return {
      id,
      name: sh.name,
      rel: `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${id}.xml"/>`,
      sheetTag: `<sheet name="${xmlEscape(sh.name)}" sheetId="${id}" r:id="rId${id}"/>`,
    };
  });

  files.push({
    name: 'xl/workbook.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries
      .map((s) => s.sheetTag)
      .join('')}</sheets></workbook>`,
  });
  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetEntries
      .map((s) => s.rel)
      .join('')}</Relationships>`,
  });
  files.push({
    name: 'xl/sharedStrings.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings
      .map((s) => `<si><t>${xmlEscape(s)}</t></si>`)
      .join('')}</sst>`,
  });
  files.push({ name: 'xl/styles.xml', content: stylesXml });

  return buildZip(files);
}

function createFakeReadRepo(
  overrides: Partial<ItemMasterImportReadRepositoryContract> = {},
): ItemMasterImportReadRepositoryContract {
  return {
    async findMaterialsForMatching() {
      return [];
    },
    async findSizesByMaterialIds() {
      return [];
    },
    async findActiveSuppliersByMaterialIds() {
      return [];
    },
    async findPartsByNormalizedPartNumbers() {
      return [];
    },
    async findActiveVendorsByGstinsOrNames() {
      return [
        {
          id: '99999999-9999-4999-8999-999999999901',
          vendorCode: 'VND-00001',
          displayName: 'Chaand International',
          legalName: 'Chaand International Pvt. Ltd.',
          gstin: '27AMYPS5707J1Z5',
          status: 'ACTIVE',
        },
      ];
    },
    ...overrides,
  };
}

function buildClientLikeWorkbook(): Buffer {
  return buildXlsx([
    {
      name: 'RAW MATERIAL DATA',
      merges: ['A2:A4', 'B2:B4', 'C2:C4', 'E6:E9', 'A7:A9', 'B7:B9', 'C7:C9'],
      cells: [
        // Group 1: EN1A with multi-row unmerged supplier (Chaand International)
        { ref: 'A1', value: 'RM GRADE' },
        { ref: 'B1', value: 'MATERIAL NO.' },
        { ref: 'C1', value: 'MATERIAL DESCRIPTION' },
        { ref: 'D1', value: 'RM SIZE (MM)' },
        { ref: 'E1', value: 'RM SUPPLIER NAME' },
        { ref: 'A2', value: 'EN1A' },
        { ref: 'B2', value: '1.0715' },
        { ref: 'C2', value: 'EN1A,\u00a0Bright Bar' },
        { ref: 'D2', value: 'Ø6.35' },
        { ref: 'D3', value: 'Ø10.00' },
        { ref: 'E3', value: 'Chaand International' },
        { ref: 'E4', value: '1902, Aditya Enclave, Mumbai' },
        { ref: 'D4', value: 'Ø23.00' },
        { ref: 'E5', value: 'GSTIN : 27AMYPS5707J1Z5' },

        // Group 2: SS431 with repeated header typo & header-merged supplier + trailing blank row
        { ref: 'A6', value: 'RM GRADE' },
        { ref: 'B6', value: 'MATERIAL NO.' },
        { ref: 'C6', value: 'MATERIAL DISCRIPTION' },
        { ref: 'D6', value: 'RM SIZE' },
        {
          ref: 'E6',
          value: 'D H BARS & WIRES PRIVATE LIMITED\nNavi Mumbai\nGSTIN : 27MBCD6998E1ZB',
        },
        { ref: 'A7', value: 'SS431                        (  X17CrNi16-2)' },
        { ref: 'B7', value: '1.4057' },
        { ref: 'C7', value: 'Bright Bar QT900' },
        { ref: 'D7', value: 'Ø25.10' },
        { ref: 'D8', value: 'Ø28.02' },
        // Row 9 has blank D9 -> trailing empty size row inside merge
      ],
    },
    {
      name: 'LIST OF PARTS',
      cells: [
        { ref: 'A1', value: 'SR. NO.' },
        { ref: 'B1', value: 'PART NO. / DRAWING NO..' },
        { ref: 'C1', value: 'DRAWING REV.' },
        { ref: 'D1', value: 'DRAWING REV. DATE' },
        { ref: 'E1', value: 'CODE NO.' },
        { ref: 'F1', value: 'PART DESCRIPTION / PART NAME' },
        { ref: 'G1', value: 'RAW MATERIAL SIZE' },
        { ref: 'H1', value: 'MATERIAL GRADE' },
        { ref: 'I1', value: 'Weight Per Piece (kg)' },

        // Row 2: text DD.MM.YY date + leading zero part number + numeric zero-padded rev style=2
        { ref: 'A2', value: '1', type: 'n' },
        { ref: 'B2', value: '0043174' },
        { ref: 'C2', value: '2', type: 'n', style: 2 },
        { ref: 'D2', value: '19.09.16' },
        { ref: 'E2', value: '229', type: 'n' },
        { ref: 'F2', value: 'AEGIS B15 SW MECH DRIVE SHAFT' },
        { ref: 'G2', value: 'Ø23.00' },
        { ref: 'H2', value: 'EN1A' },
        { ref: 'I2', value: '0.439', type: 'n' },

        // Row 3: SS431 alias + Excel date serial (42933 = 2017-07-17)
        { ref: 'A3', value: '2', type: 'n' },
        { ref: 'B3', value: '6201255000' },
        { ref: 'C3', value: '06' },
        { ref: 'D3', value: '42933', type: 'n', style: 1 },
        { ref: 'E3', value: '236', type: 'n' },
        { ref: 'F3', value: 'L.H. SELECTOR' },
        { ref: 'G3', value: 'Ø25.10' },
        { ref: 'H3', value: 'SS431' },
        { ref: 'I3', value: '0.607', type: 'n' },

        // Row 4: ISO date cell t="d" + invalid size under EN1A
        { ref: 'A4', value: '3', type: 'n' },
        { ref: 'B4', value: 'BADSIZE-1' },
        { ref: 'C4', value: '01' },
        { ref: 'D4', value: '2022-09-06', type: 'd' },
        { ref: 'E4', value: '500' },
        { ref: 'F4', value: 'BAD SIZE PART' },
        { ref: 'G4', value: 'Ø99.00' },
        { ref: 'H4', value: 'EN1A' },
        { ref: 'I4', value: '0.32', type: 'n' },
      ],
    },
  ]);
}

describe('Item Master Stage 3.2 — Excel Upload, Parsing, Preview & Validation', () => {
  it('parses merged parent cells, repeated headers, multi-row & header-merged suppliers, trailing blanks, dates, leading zeroes, and alias matching', async () => {
    const readRepo = createFakeReadRepo();
    const service = createItemMasterImportPreviewService({ readRepo });

    const preview = await service.previewWorkbook({
      buffer: buildClientLikeWorkbook(),
      originalFilename: 'ERP Data.xlsx',
      sha256Checksum: 'a'.repeat(64),
      userId: USER_A,
    });

    // Materials: EN1A and SS431 (X17CrNi16-2)
    assert.equal(preview.materials.length, 2);
    assert.equal(preview.materials[0]?.materialGrade, 'EN1A');
    assert.equal(preview.materials[0]?.description, 'EN1A, Bright Bar');
    assert.equal(preview.materials[1]?.materialGrade, 'SS431 ( X17CrNi16-2)');
    assert.ok(preview.materials[1]?.warnings.some((w) => w.includes('blank trailing size')));

    // Sizes: 3 under EN1A + 2 under SS431 (blank row 9 ignored)
    assert.equal(preview.sizes.length, 5);
    assert.equal(preview.sizes[1]?.sizeLabel, 'Ø10.00');

    // Suppliers: Chaand International matched by GSTIN (VERIFIED); D H BARS unmatched (NEEDS_REVIEW), both rawMaterialSizeId=null
    assert.equal(preview.suppliers.length, 2);
    assert.equal(preview.suppliers[0]?.rawMaterialSizeId, null);
    assert.equal(preview.suppliers[0]?.proposedMatchStatus, 'VERIFIED');
    assert.equal(
      preview.suppliers[0]?.matchedVendor?.id,
      '99999999-9999-4999-8999-999999999901',
    );
    assert.equal(preview.suppliers[1]?.proposedMatchStatus, 'NEEDS_REVIEW');
    assert.equal(preview.suppliers[1]?.matchedVendor, null);
    assert.ok(preview.suppliers[1]?.rawSupplierText.includes('D H BARS & WIRES'));

    // Parts:
    assert.equal(preview.parts.length, 3);
    assert.equal(preview.parts[0]?.partNumber, '0043174');
    assert.equal(preview.parts[0]?.drawingRevision, '02');
    assert.equal(preview.parts[0]?.drawingRevisionDate, '2016-09-19');
    assert.equal(preview.parts[0]?.status, 'READY_TO_INSERT');

    // SS431 canonical alias + Excel serial date 42933 -> 2017-07-17
    assert.equal(preview.parts[1]?.drawingRevisionDate, '2017-07-17');
    assert.equal(preview.parts[1]?.matchedMaterial.matchType, 'ALIAS');
    assert.equal(preview.parts[1]?.status, 'READY_TO_INSERT');

    // Invalid size under EN1A -> ERROR
    assert.equal(preview.parts[2]?.drawingRevisionDate, '2022-09-06');
    assert.equal(preview.parts[2]?.status, 'ERROR');
  });

  it('rejects missing worksheets, invalid ZIP workbooks, invalid dates, and invalid weights', async () => {
    const service = createItemMasterImportPreviewService({
      readRepo: createFakeReadRepo(),
    });

    await assert.rejects(
      () =>
        service.previewWorkbook({
          buffer: Buffer.from('not-a-zip'),
          originalFilename: 'bad.xlsx',
          sha256Checksum: 'b'.repeat(64),
          userId: USER_A,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const missingPartsSheet = buildXlsx([
      { name: 'RAW MATERIAL DATA', cells: [{ ref: 'A1', value: 'RM GRADE' }] },
    ]);
    await assert.rejects(
      () =>
        service.previewWorkbook({
          buffer: missingPartsSheet,
          originalFilename: 'missing.xlsx',
          sha256Checksum: 'c'.repeat(64),
          userId: USER_A,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Invalid calendar date and non-positive weight in LIST OF PARTS
    const badPartData = buildXlsx([
      {
        name: 'RAW MATERIAL DATA',
        cells: [
          { ref: 'A1', value: 'RM GRADE' },
          { ref: 'B1', value: 'MATERIAL NO.' },
          { ref: 'C1', value: 'MATERIAL DESCRIPTION' },
          { ref: 'D1', value: 'RM SIZE' },
          { ref: 'A2', value: 'EN1A' },
          { ref: 'D2', value: 'Ø10.00' },
        ],
      },
      {
        name: 'LIST OF PARTS',
        cells: [
          { ref: 'B1', value: 'PART NO.' },
          { ref: 'D1', value: 'DRAWING REV. DATE' },
          { ref: 'F1', value: 'PART DESCRIPTION' },
          { ref: 'G1', value: 'RAW MATERIAL SIZE' },
          { ref: 'H1', value: 'MATERIAL GRADE' },
          { ref: 'I1', value: 'WEIGHT' },
          { ref: 'B2', value: 'P-1' },
          { ref: 'D2', value: '31.02.20' },
          { ref: 'F2', value: 'BAD PART' },
          { ref: 'G2', value: 'Ø10.0' },
          { ref: 'H2', value: 'EN1A' },
          { ref: 'I2', value: '0' },
        ],
      },
    ]);
    const preview = await service.previewWorkbook({
      buffer: badPartData,
      originalFilename: 'bad-rows.xlsx',
      sha256Checksum: 'd'.repeat(64),
      userId: USER_A,
    });
    assert.equal(preview.parts[0]?.status, 'ERROR');
    assert.ok(preview.parts[0]?.errors.some((e) => e.includes('Invalid calendar date')));
    assert.ok(preview.parts[0]?.errors.some((e) => e.includes('greater than zero')));
    assert.ok(preview.parts[0]?.errors.some((e) => e.includes('not available under material')));
  });

  it('classifies existing identical records as SKIP and conflicting records as REVIEW, with zero DB writes', async () => {
    const readRepo = createFakeReadRepo({
      async findMaterialsForMatching() {
        return [
          {
            id: 'mat-1',
            materialGrade: 'EN1A',
            materialNumber: '1.0715',
            description: 'EN1A, Bright Bar',
            isActive: true,
          },
          {
            id: 'mat-2',
            materialGrade: 'SS431 ( X17CrNi16-2)',
            materialNumber: '1.4057-OLD',
            description: 'Different Desc',
            isActive: true,
          },
        ];
      },
      async findSizesByMaterialIds() {
        return [
          {
            id: 'sz-1',
            rawMaterialId: 'mat-1',
            sizeLabel: 'Ø6.35',
            normalizedSize: 'Ø6.35',
            isActive: true,
          },
        ];
      },
      async findPartsByNormalizedPartNumbers() {
        return [
          {
            id: 'part-1',
            partNumber: '0043174',
            drawingRevision: '02',
            drawingRevisionDate: '2016-09-19',
            codeNumber: '229',
            partDescription: 'AEGIS B15 SW MECH DRIVE SHAFT',
            rawMaterialId: 'mat-1',
            rawMaterialSizeId: 'sz-1',
            weightPerPieceKg: '0.4390',
            isActive: true,
          },
        ];
      },
    });

    // Ensure readRepo has no write methods
    assert.deepEqual(Object.keys(readRepo).sort(), [
      'findActiveSuppliersByMaterialIds',
      'findActiveVendorsByGstinsOrNames',
      'findMaterialsForMatching',
      'findPartsByNormalizedPartNumbers',
      'findSizesByMaterialIds',
    ]);

    const service = createItemMasterImportPreviewService({
      readRepo,
      previewStore: createImportPreviewStore<FullImportPreviewData>({
        storageDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-test-prev-')),
      }),
    });
    const preview = await service.previewWorkbook({
      buffer: buildClientLikeWorkbook(),
      originalFilename: 'dup-check.xlsx',
      sha256Checksum: 'e'.repeat(64),
      userId: USER_A,
    });

    assert.equal(preview.materials[0]?.status, 'UNCHANGED');
    assert.equal(preview.materials[1]?.status, 'UPDATE_PENDING');
    assert.deepEqual(preview.materials[1]?.changedFields, ['materialNumber', 'description']);
    assert.equal(preview.sizes[0]?.status, 'UNCHANGED');
    assert.equal(preview.parts[0]?.status, 'UNCHANGED');
  });

  it('enforces preview token ownership, expiration, restart persistence, and single-use consume', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-prev-store-'));
    try {
      let now = new Date('2026-12-15T10:00:00Z');
      const store1 = createImportPreviewStore<FullImportPreviewData>({
        now: () => now,
        storageDir: tempDir,
        maxStoredPreviews: 2,
      });
      const saved = store1.save({
        userId: USER_A,
        workbookSha256: 'f'.repeat(64),
        originalFilename: 'test.xlsx',
        data: {} as FullImportPreviewData,
        ttlMs: 60_000,
      });

      // Simulate restart with a new store instance pointing to the same storageDir
      const store2 = createImportPreviewStore<FullImportPreviewData>({
        now: () => now,
        storageDir: tempDir,
      });
      assert.equal(store2.getForUser(saved.token, USER_A).originalFilename, 'test.xlsx');

      assert.throws(
        () => store2.getForUser(saved.token, USER_B),
        (err: unknown) => err instanceof ApiError && err.statusCode === 403,
      );

      // Single-use consume
      const consumed = store2.consumeForUser(saved.token, USER_A);
      assert.equal(consumed.token, saved.token);
      assert.throws(
        () => store2.getForUser(saved.token, USER_A),
        (err: unknown) => err instanceof ApiError && err.statusCode === 404,
      );

      // Expiration
      const saved2 = store1.save({
        userId: USER_A,
        workbookSha256: 'f'.repeat(64),
        originalFilename: 'exp.xlsx',
        data: {} as FullImportPreviewData,
        ttlMs: 60_000,
      });
      now = new Date('2026-12-15T10:02:00Z');
      assert.throws(
        () => store2.getForUser(saved2.token, USER_A),
        (err: unknown) => err instanceof ApiError && err.statusCode === 404,
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('hardens XLSX reader against XXE DOCTYPE, path traversal, 1904 dates, and uncached formulas', async () => {
    const xxeZip = buildZip([
      {
        name: 'xl/workbook.xml',
        content: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><workbook/>',
      },
      { name: 'xl/_rels/workbook.xml.rels', content: '<Relationships/>' },
    ]);
    assert.throws(
      () => readXlsxWorkbook(xxeZip),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const traversalZip = buildZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<workbook><sheets><sheet name="RAW MATERIAL DATA" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<Relationships><Relationship Id="rId1" Target="../../etc/passwd"/></Relationships>',
      },
    ]);
    assert.throws(
      () => readXlsxWorkbook(traversalZip),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // 1904 date system + formula cell missing cached <v>
    const wb1904 = buildZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="RAW MATERIAL DATA" sheetId="1" r:id="rId1"/><sheet name="LIST OF PARTS" sheetId="2" r:id="rId2"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>RM GRADE</t></is></c><c r="B1" t="inlineStr"><is><t>MATERIAL NO.</t></is></c><c r="C1" t="inlineStr"><is><t>MATERIAL DESCRIPTION</t></is></c><c r="D1" t="inlineStr"><is><t>RM SIZE</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>EN1A</t></is></c><c r="D2" t="inlineStr"><is><t>Ø10.00</t></is></c></row></sheetData></worksheet>',
      },
      {
        name: 'xl/worksheets/sheet2.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>PART NO.</t></is></c><c r="D1" t="inlineStr"><is><t>DRAWING REV. DATE</t></is></c><c r="F1" t="inlineStr"><is><t>PART DESCRIPTION</t></is></c><c r="G1" t="inlineStr"><is><t>RAW MATERIAL SIZE</t></is></c><c r="H1" t="inlineStr"><is><t>MATERIAL GRADE</t></is></c><c r="I1" t="inlineStr"><is><t>WEIGHT</t></is></c></row><row r="2"><c r="B2" t="inlineStr"><is><t>P-1904</t></is></c><c r="D2" t="n"><v>1</v></c><c r="F2" t="inlineStr"><is><t>1904 Part</t></is></c><c r="G2" t="inlineStr"><is><t>Ø10.00</t></is></c><c r="H2" t="inlineStr"><is><t>EN1A</t></is></c><c r="I2" t="n"><f>A1+1</f></c></row></sheetData></worksheet>',
      },
    ]);

    const svc = createItemMasterImportPreviewService({ readRepo: createFakeReadRepo() });
    const prev1904 = await svc.previewWorkbook({
      buffer: wb1904,
      originalFilename: '1904.xlsx',
      sha256Checksum: '1'.repeat(64),
      userId: USER_A,
    });
    assert.equal(prev1904.parts[0]?.drawingRevisionDate, '1904-01-02');
    assert.ok(
      prev1904.parts[0]?.errors.some((e) => e.includes('Formula weight cell is missing cached value')),
    );
  });

async function dispatchExpress(
  app: express.Express,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: Buffer;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const reqBase = new PassThrough();
  const reqStream = Object.assign(reqBase, {
    method: opts.method,
    url: opts.url,
    headers: Object.fromEntries(
      Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    ),
    socket: { remoteAddress: '127.0.0.1' },
    connection: { remoteAddress: '127.0.0.1' },
    pipe: PassThrough.prototype.pipe.bind(reqBase) as PassThrough['pipe'],
    on: PassThrough.prototype.on.bind(reqBase) as unknown as PassThrough['on'],
    once: PassThrough.prototype.once.bind(reqBase) as unknown as PassThrough['once'],
    pause: PassThrough.prototype.pause.bind(reqBase) as unknown as PassThrough['pause'],
    resume: PassThrough.prototype.resume.bind(reqBase) as unknown as PassThrough['resume'],
    read: PassThrough.prototype.read.bind(reqBase) as PassThrough['read'],
    push: PassThrough.prototype.push.bind(reqBase) as PassThrough['push'],
  });

  const chunks: Buffer[] = [];
  const res = new EventEmitter() as EventEmitter & {
    statusCode: number;
    headers: Record<string, string | string[]>;
    setHeader(name: string, val: string | string[]): void;
    getHeader(name: string): string | string[] | undefined;
    removeHeader(name: string): void;
    status(code: number): typeof res;
    json(data: unknown): typeof res;
    send(data: unknown): typeof res;
    end(chunk?: unknown): typeof res;
    write(chunk: unknown): boolean;
  };
  res.statusCode = 200;
  res.headers = {};
  res.setHeader = (name, val) => {
    res.headers[name.toLowerCase()] = val;
  };
  res.getHeader = (name) => res.headers[name.toLowerCase()];
  res.removeHeader = (name) => {
    delete res.headers[name.toLowerCase()];
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.write = (chunk) => {
    if (chunk !== undefined) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return true;
  };
  res.json = (data) => {
    chunks.push(Buffer.from(JSON.stringify(data)));
    res.emit('finish');
    return res;
  };
  res.send = (data) => {
    if (data !== undefined) {
      chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
    }
    res.emit('finish');
    return res;
  };
  res.end = (chunk) => {
    if (chunk !== undefined) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    res.emit('finish');
    return res;
  };

  return new Promise((resolve, reject) => {
    res.on('finish', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      resolve({
        status: res.statusCode,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
      });
    });

    (app as unknown as (req: unknown, res: unknown, next: (err?: unknown) => void) => void)(
      reqStream,
      res,
      (err) => {
        if (err) reject(err);
      },
    );

    setImmediate(() => {
      if (opts.body) {
        reqStream.push(opts.body);
      }
      reqStream.push(null);
    });
  });
}

function buildMultipartBody(
  fieldName: string,
  filename: string,
  contentType: string,
  fileBuffer: Buffer,
): { boundary: string; body: Buffer } {
  const boundary = '----RollamoTestBoundary123456';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { boundary, body: Buffer.concat([head, fileBuffer, tail]) };
}

  it('enforces auth, CSRF, RBAC, file type, and file size on POST /import/preview', async () => {
    const unauthApp = express();
    unauthApp.use('/api/v1/item-master/import', createItemMasterImportRoutes());
    unauthApp.use(errorMiddleware);

    const unauthRes = await dispatchExpress(unauthApp, {
      method: 'POST',
      url: '/api/v1/item-master/import/preview',
    });
    assert.equal(unauthRes.status, 401);

    const sessionId = '99999999-9999-4999-8999-999999999999';
    const csrfSecret = 'test-csrf-secret-32-chars-minimum!';
    const allowedOrigin = 'http://localhost:5173';
    const validCsrf = issueCsrfToken(sessionId, csrfSecret);
    const requireCsrf = createCsrfMiddleware({
      getAllowedOrigins: () => [allowedOrigin],
      getCsrfSecret: () => csrfSecret,
      securityEventRepo: { async record() { return {} as never; } },
    });
    const { requirePermission } = createRbacMiddleware({
      securityEventRepo: { async record() { return {} as never; } },
    });

    let perms: string[] = [];
    const app = express();
    app.use(cookieParser('test-secret-that-is-at-least-32-characters-long'));
    app.use((req, _res, next) => {
      req.user = {
        id: USER_A,
        email: 'engineer@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r1', code: 'ADMIN', name: 'Admin' }],
        permissions: perms,
      };
      req.authSessionId = sessionId;
      next();
    });

    const controller = createItemMasterImportController(
      createItemMasterImportPreviewService({ readRepo: createFakeReadRepo() }),
      () => 20_000,
    );
    app.post(
      '/preview',
      requireCsrf,
      requirePermission('item_master.master_data.import'),
      controller.preview,
    );
    app.use(errorMiddleware);

    // Missing CSRF -> 403
    perms = ['item_master.master_data.import'];
    const noCsrf = await dispatchExpress(app, { method: 'POST', url: '/preview' });
    assert.equal(noCsrf.status, 403);

    // Missing permission -> 403
    perms = [];
    const noPerm = await dispatchExpress(app, {
      method: 'POST',
      url: '/preview',
      headers: {
        Origin: allowedOrigin,
        Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
        [authConfig.csrf.headerName]: validCsrf,
      },
    });
    assert.equal(noPerm.status, 403);

    // Invalid file extension -> 400
    perms = ['item_master.master_data.import'];
    const mpBad = buildMultipartBody('file', 'notes.txt', 'text/plain', Buffer.from('hello'));
    const badExt = await dispatchExpress(app, {
      method: 'POST',
      url: '/preview',
      headers: {
        Origin: allowedOrigin,
        Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
        [authConfig.csrf.headerName]: validCsrf,
        'Content-Type': `multipart/form-data; boundary=${mpBad.boundary}`,
      },
      body: mpBad.body,
    });
    assert.equal(badExt.status, 400);

    // Oversized file -> 400
    const mpBig = buildMultipartBody(
      'file',
      'big.xlsx',
      'application/octet-stream',
      Buffer.alloc(25_000),
    );
    const tooBig = await dispatchExpress(app, {
      method: 'POST',
      url: '/preview',
      headers: {
        Origin: allowedOrigin,
        Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
        [authConfig.csrf.headerName]: validCsrf,
        'Content-Type': `multipart/form-data; boundary=${mpBig.boundary}`,
      },
      body: mpBig.body,
    });
    assert.equal(tooBig.status, 400);

    // Valid .xlsx upload -> 200
    const mpOk = buildMultipartBody(
      'file',
      'ERP Data.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buildClientLikeWorkbook(),
    );
    const okRes = await dispatchExpress(app, {
      method: 'POST',
      url: '/preview',
      headers: {
        Origin: allowedOrigin,
        Cookie: `${authConfig.csrf.cookieName}=${validCsrf}`,
        [authConfig.csrf.headerName]: validCsrf,
        'Content-Type': `multipart/form-data; boundary=${mpOk.boundary}`,
      },
      body: mpOk.body,
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.success, true);
    const data = okRes.body.data as {
      previewToken: string;
      summary: { totalMaterials: number; totalParts: number };
    };
    assert.equal(data.previewToken.length, 64);
    assert.equal(data.summary.totalMaterials, 2);
    assert.equal(data.summary.totalParts, 3);
  });
});
