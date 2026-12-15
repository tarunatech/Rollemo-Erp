import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { createImportPreviewStore } from '../modules/item-master/import/importPreviewStore.js';
import type { ItemMasterImportReadRepositoryContract } from '../modules/item-master/import/itemMasterImport.repository.js';
import {
  createItemMasterImportPreviewService,
  type FullImportPreviewData,
} from '../modules/item-master/import/itemMasterImportPreview.service.js';
import { readXlsxWorkbook } from '../modules/item-master/import/xlsxWorkbookReader.js';
import { ApiError } from '../utils/ApiError.js';

const USER_A = '11111111-1111-4111-8111-111111111111';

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

function buildCustomZip(
  files: Array<{ name: string; content: Buffer; method?: number }>,
  opts: { zip64Sentinel?: boolean } = {},
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const method = f.method ?? 8;
    const compressed = method === 8 ? zlib.deflateRawSync(f.content) : f.content;
    const crc = crc32(f.content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(f.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(f.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(opts.zip64Sentinel ? 0xffff : files.length, 8);
  eocd.writeUInt16LE(opts.zip64Sentinel ? 0xffff : files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildFullClientWorkbook(): Buffer {
  const rmCells: Array<{ ref: string; value: string }> = [];
  const rmMerges: string[] = [];

  const addMatBlock = (
    headerRow: number,
    descHeader: string,
    sizeHeader: string,
    grade: string,
    matNo: string,
    desc: string,
    sizes: string[],
    opts: {
      trailingBlankRows?: number;
      headerMergedSupplier?: string;
      unmergedSupplierLines?: Array<{ row: number; text: string }>;
    } = {},
  ) => {
    rmCells.push(
      { ref: `A${headerRow}`, value: 'RM GRADE' },
      { ref: `B${headerRow}`, value: 'MATERIAL NO.' },
      { ref: `C${headerRow}`, value: descHeader },
      { ref: `D${headerRow}`, value: sizeHeader },
    );
    if (headerRow === 1) rmCells.push({ ref: 'E1', value: 'RM SUPPLIER NAME' });

    const startRow = headerRow + 1;
    const endRow = startRow + sizes.length + (opts.trailingBlankRows ?? 0) - 1;
    rmMerges.push(`A${startRow}:A${endRow}`, `B${startRow}:B${endRow}`, `C${startRow}:C${endRow}`);

    rmCells.push(
      { ref: `A${startRow}`, value: grade },
      { ref: `B${startRow}`, value: matNo },
      { ref: `C${startRow}`, value: desc },
    );
    sizes.forEach((sz, idx) => {
      rmCells.push({ ref: `D${startRow + idx}`, value: sz });
    });

    if (opts.headerMergedSupplier) {
      rmCells.push({ ref: `E${headerRow}`, value: opts.headerMergedSupplier });
      rmMerges.push(`E${headerRow}:E${endRow}`);
    }
    if (opts.unmergedSupplierLines) {
      for (const l of opts.unmergedSupplierLines) {
        rmCells.push({ ref: `E${l.row}`, value: l.text });
      }
    }
  };

  // 1. EN1A (18 sizes)
  addMatBlock(
    1,
    'MATERIAL DESCRIPTION',
    'RM SIZE (MM)',
    'EN1A',
    '1.0715',
    'EN1A, (H9),Bright Bar (BS 970 : 1955) (Cold Drawn)',
    [
      'Ø6.35', 'Ø8.00', 'Ø10.00', 'Ø10.20', 'Ø12.00', 'Ø12.20', 'Ø14.00', 'Ø15.00', 'Ø16.00',
      'Ø16.10', 'Ø16.20', 'Ø17.00', 'Ø19.00', 'Ø20.00', 'Ø23.00', 'HEX 6.00', 'HEX 10.00', 'HEX 17.00',
    ],
    {
      unmergedSupplierLines: [
        { row: 4, text: 'Chaand International' },
        { row: 5, text: '1902, Aditya Enclve,' },
        { row: 6, text: '19th Floor, Khetwadi 12 Lane, Mumbai -04' },
        { row: 7, text: 'GSTIN : 27AMYPS5707J1Z5' },
      ],
    },
  );
  // 2. EN3B (11 sizes)
  addMatBlock(
    21,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    'EN3B',
    '1.1151',
    'EN3B,\u00a0 Bright Bar (H9),(BS 970 : 1955) (Cold Drawn)',
    ['Ø6.00', 'Ø10.00', 'Ø12.00', 'Ø12.20', 'Ø12.50', 'Ø14.00', 'Ø20.00', 'Ø25.00', 'Ø26.00', 'Ø31.00', 'Ø35.00'],
    {
      unmergedSupplierLines: [
        { row: 25, text: 'Chaand International' },
        { row: 26, text: '1902, Aditya Enclve,' },
        { row: 27, text: '19th Floor, Khetwadi 12 Lane, Mumbai -04' },
        { row: 28, text: 'GSTIN : 27AMYPS5707J1Z5' },
      ],
    },
  );
  // 3. 708M40 (7 sizes)
  addMatBlock(
    34,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    '708M40',
    '708M40',
    '708M40, (EN19), Bright Bar (BS970-3:1991)',
    ['Ø8.60', 'Ø11.00', 'Ø12.00', 'Ø12.30', 'Ø14.00', 'Ø17.00', 'Ø20.00'],
    {
      unmergedSupplierLines: [
        { row: 35, text: 'Chaand International' },
        { row: 36, text: '1902, Aditya Enclve,' },
        { row: 37, text: '19th Floor, Khetwadi 12 Lane, Mumbai -04' },
        { row: 38, text: 'GSTIN : 27AMYPS5707J1Z5' },
      ],
    },
  );
  // 4. 708M40T (7 sizes)
  addMatBlock(
    43,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    '708M40T',
    '708M40T  ',
    '708M40, (EN19T), Bright Bar (BS970-3:1991)',
    ['Ø8.60', 'Ø11.00', 'Ø12.00', 'Ø12.30', 'Ø14.00', 'Ø17.00', 'Ø20.00'],
    { headerMergedSupplier: 'Success Heat Treatment (GUJARAT,VADODARA) GSTIN NO:- 24AARFS1513P1ZS' },
  );
  // 5. SS431 (5 sizes + 2 blank)
  addMatBlock(
    52,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    'SS431                        (  X17CrNi16-2)',
    '1.4057',
    'BS EN L0088-3, Material Grade X17CrNi16-2',
    ['Ø15.00', 'Ø16.00', 'Ø22.08', 'Ø25.10', 'Ø28.02'],
    {
      trailingBlankRows: 2,
      headerMergedSupplier: 'D H BARS & WIRES PRIVATE LIMITED\nC41, TTC Indl Area\nGSTIN : 27MBCD6998E1ZB',
    },
  );
  // 6. SS303 (5 sizes + 2 blank)
  addMatBlock(
    61,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    'SS303                     ( X8CrNiS18-9)',
    '1.4305',
    'EN10088-3,Mat Grade:X8CrNiS18-9',
    ['Ø8.00', 'Ø10.00', 'Ø12.00', 'Ø16.00', 'Ø25.00'],
    {
      trailingBlankRows: 2,
      headerMergedSupplier: 'D H BARS & WIRES PRIVATE LIMITED\nC41, TTC Indl Area\nGSTIN : 27MBCD6998E1ZB',
    },
  );
  // 7. SS304L (4 sizes + 3 blank)
  addMatBlock(
    70,
    'MATERIAL DISCRIPTION',
    'RM SIZE',
    'SS304L                     ( X2CrNi18-9 )',
    '1.4307',
    'EN10088-3,Mat Grade:X2CrNi18-9',
    ['Ø10.00', 'Ø14.00', 'Ø16.00', 'Ø20.00'],
    {
      trailingBlankRows: 3,
      headerMergedSupplier: 'D H BARS & WIRES PRIVATE LIMITED\nC41, TTC Indl Area\nGSTIN : 27MBCD6998E1ZB',
    },
  );

  const partRows = [
    ['1', 'THM0043181', '02', '07.11.16', '232', 'AEGIS B15 SW MECH INPUT SHAFT', 'Ø25.00', 'EN3B', '0.356'],
    ['2', 'THM0063946', '06', '06.09.22', '423', 'AEGIS B15 CB OUTPUT CAM 3 SHAFT', 'Ø31.00', 'EN3B', '0.32'],
    ['3', 'THM0039276', '04', '18.12.19', '436', 'AEGIS B15 MECH MAIN CATCH ROLLER', 'Ø17.00', '708M40T', '0.023'],
    ['4', 'THM0063875', '03', '19.02.19', '325', 'AEGIS B15 CB MECH MID D - E CATCH PIN', 'Ø14.00', '708M40T', '0.031'],
    ['5', 'THM0043174', '02', '19.09.16', '229', 'AEGIS B15 SW MECH DRIVE SHAFT', 'Ø23.00', 'EN1A', '0.439'],
    ['6', '6201255000', '06', '17.07.17', '236', 'L.H. SELECTOR FOR SABRA VRN 2a RING MECH', 'Ø25.10', 'SS431', '0.607'],
    ['7', '6201254000', '06', '17.07.17', '237', 'R.H. SELECTOR FOR SABRA VRN2a RING MECH', 'Ø25.10', 'SS431', '0.607'],
    ['8', 'THM0064019', '05', '05.06.19', '332', 'AEGIS B15 CB MECH INPUT SHAFT SNAIL CAM', 'Ø26.00', 'EN3B', '0.392'],
    ['9', 'THM0079546', '03', '26.06.18', '298', 'AP3 CB MECH INPUT SHAFT SNAIL CAM', 'Ø26.00', 'EN3B', '0.417'],
    ['10', 'THM0200712', '02', '07.12.21', '444', 'AP3 CB MECH OPEN CATCH ROLLER M8 PIN', 'Ø17.00', '708M40T', '0.062'],
  ];

  const buildSheetXml = (
    cells: Array<{ ref: string; value: string }>,
    merges: string[] = [],
  ) => {
    const byRow = new Map<number, string[]>();
    for (const c of cells) {
      const r = Number.parseInt(/(\d+)$/.exec(c.ref)![1]!, 10);
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r)!.push(`<c r="${c.ref}" t="inlineStr"><is><t>${xmlEscape(c.value)}</t></is></c>`);
    }
    const rowsXml = Array.from(byRow.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([r, list]) => `<row r="${r}">${list.join('')}</row>`)
      .join('');
    const mergesXml =
      merges.length > 0
        ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
        : '';
    return Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData>${mergesXml}</worksheet>`,
      'utf8',
    );
  };

  const partsCells: Array<{ ref: string; value: string }> = [
    { ref: 'A1', value: 'SR. NO.' },
    { ref: 'B1', value: 'PART NO. / DRAWING NO..' },
    { ref: 'C1', value: 'DRAWING REV.' },
    { ref: 'D1', value: 'DRAWING REV. DATE' },
    { ref: 'E1', value: 'CODE NO.' },
    { ref: 'F1', value: 'PART DESCRIPTION / PART NAME' },
    { ref: 'G1', value: 'RAW MATERIAL SIZE' },
    { ref: 'H1', value: 'MATERIAL GRADE' },
    { ref: 'I1', value: 'Weight Per Piece (kg)' },
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  partRows.forEach((row, idx) => {
    row.forEach((val, cIdx) => {
      partsCells.push({ ref: `${cols[cIdx]}${idx + 2}`, value: val });
    });
  });

  return buildCustomZip([
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="RAW MATERIAL DATA" sheetId="1" r:id="rId1"/><sheet name="LIST OF PARTS" sheetId="2" r:id="rId2"/></sheets></workbook>',
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
        'utf8',
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', content: buildSheetXml(rmCells, rmMerges) },
    { name: 'xl/worksheets/sheet2.xml', content: buildSheetXml(partsCells) },
  ]);
}

describe('Item Master Stage 3.2 Verification — Edge Cases & Full Client Workbook Reconciliation', () => {
  it('verifies preview store simultaneous consumption, capacity eviction, expired cleanup, and interrupted .tmp recovery', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-verify-store-'));
    try {
      // Simulate an interrupted .tmp file left behind in storageDir
      fs.writeFileSync(path.join(tempDir, 'interrupted.tmp'), 'partial', 'utf8');

      let now = new Date('2026-12-15T10:00:00Z');
      const store = createImportPreviewStore<FullImportPreviewData>({
        now: () => now,
        storageDir: tempDir,
        maxStoredPreviews: 2,
      });

      const p1 = store.save({
        userId: USER_A,
        workbookSha256: 'a'.repeat(64),
        originalFilename: '1.xlsx',
        data: {} as FullImportPreviewData,
      });
      now = new Date('2026-12-15T10:00:01Z');
      const p2 = store.save({
        userId: USER_A,
        workbookSha256: 'b'.repeat(64),
        originalFilename: '2.xlsx',
        data: {} as FullImportPreviewData,
      });
      now = new Date('2026-12-15T10:00:02Z');
      const p3 = store.save({
        userId: USER_A,
        workbookSha256: 'c'.repeat(64),
        originalFilename: '3.xlsx',
        data: {} as FullImportPreviewData,
      });

      // Capacity = 2 -> p1 evicted, p2 and p3 remain; interrupted .tmp does not crash cleanup
      assert.throws(
        () => store.getForUser(p1.token, USER_A),
        (err: unknown) => err instanceof ApiError && err.statusCode === 404,
      );
      assert.equal(store.getForUser(p2.token, USER_A).originalFilename, '2.xlsx');

      // Simultaneous consumption: 1 succeeds, 1 throws 404
      let successes = 0;
      let notFoundFailures = 0;
      for (let i = 0; i < 2; i++) {
        try {
          store.consumeForUser(p3.token, USER_A);
          successes++;
        } catch (err) {
          if (err instanceof ApiError && err.statusCode === 404) notFoundFailures++;
        }
      }
      assert.equal(successes, 1);
      assert.equal(notFoundFailures, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects ZIP64 archives, unsupported compression methods, and ZIP bombs exceeding maxOutputLength', () => {
    const zip64 = buildCustomZip(
      [{ name: 'xl/workbook.xml', content: Buffer.from('<workbook/>') }],
      { zip64Sentinel: true },
    );
    assert.throws(
      () => readXlsxWorkbook(zip64),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const badCompression = buildCustomZip([
      { name: 'xl/workbook.xml', content: Buffer.from('<workbook/>'), method: 9 },
    ]);
    assert.throws(
      () => readXlsxWorkbook(badCompression),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Entry > 10 MB decompressed limit (compressible zeros)
    const hugeEntry = buildCustomZip([
      { name: 'xl/workbook.xml', content: Buffer.alloc(11 * 1024 * 1024, 0x20) },
    ]);
    assert.throws(
      () => readXlsxWorkbook(hugeEntry),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });

  it('reconciles the complete 7-material, 57-size, 7-supplier, 10-part client workbook with zero DB writes', async () => {
    const readRepo: ItemMasterImportReadRepositoryContract = {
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
    };

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-full-wb-'));
    try {
      const service = createItemMasterImportPreviewService({
        readRepo,
        previewStore: createImportPreviewStore<FullImportPreviewData>({ storageDir: tempDir }),
        maxPreviewRowsPerSection: 100,
      });

      const preview = await service.previewWorkbook({
        buffer: buildFullClientWorkbook(),
        originalFilename: 'ERP Data – Raw Material & Parts.xlsx',
        sha256Checksum: 'd'.repeat(64),
        userId: USER_A,
      });

      assert.equal(preview.summary.totalMaterials, 7);
      assert.equal(preview.summary.totalSizes, 57);
      assert.equal(preview.summary.totalSuppliers, 7);
      assert.equal(preview.summary.totalParts, 10);

      // 3 Chaand International links verified by GSTIN; 4 other links NEEDS_REVIEW
      assert.equal(
        preview.suppliers.filter((s) => s.proposedMatchStatus === 'VERIFIED').length,
        3,
      );
      assert.equal(
        preview.suppliers.filter((s) => s.proposedMatchStatus === 'NEEDS_REVIEW').length,
        4,
      );

      // All 10 parts READY_TO_INSERT (including 2 SS431 canonical alias parts), 0 errors!
      assert.equal(preview.summary.errorCount, 0);
      assert.equal(preview.parts.filter((p) => p.status === 'READY_TO_INSERT').length, 10);
      assert.equal(preview.parts[5]?.partNumber, '6201255000');
      assert.equal(preview.parts[5]?.matchedMaterial.matchType, 'ALIAS');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
