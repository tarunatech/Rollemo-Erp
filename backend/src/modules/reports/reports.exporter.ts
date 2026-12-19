import zlib from 'node:zlib';
import PDFDocument from 'pdfkit';
import { buildSafeContentDisposition } from '../documents/index.js';
import type {
  ExportFormat,
  ReportColumnDef,
  ReportDefinitionMeta,
  ReportKpiMetric,
  ReportTableRow,
} from './reports.types.js';

export const MAX_EXPORT_ROWS = 5000;

/**
 * Neutralizes spreadsheet formula injection (CSV / Excel DDE payloads)
 * on untrusted text values by prefixing dangerous leading triggers with a single quote.
 */
export function neutralizeSpreadsheetString(raw: string): string {
  if (raw.length === 0) return raw;
  const trimmedLead = raw.replace(/^[\u0000-\u0020]+/, '');
  if (
    /^[=+\-@\t\r]/.test(raw) ||
    (trimmedLead.length > 0 && /^[=+\-@\t\r]/.test(trimmedLead))
  ) {
    return `'${raw}`;
  }
  return raw;
}

function formatRawCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'YES' : 'NO';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  return neutralizeSpreadsheetString(String(value));
}

function escapeCsvCell(text: string): string {
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnIndexToExcelCol(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

// IEEE 802.3 CRC-32 table for valid PKZIP archive output
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.content);
    const crc = crc32(entry.content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.content.length, 24);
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

  const centralDirSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function renderCsvBuffer(
  columns: ReportColumnDef[],
  rows: ReportTableRow[],
): Buffer {
  const headerLine = columns.map((c) => escapeCsvCell(neutralizeSpreadsheetString(c.label))).join(',');
  const lines = [headerLine];
  for (const row of rows) {
    const cells = columns.map((c) => {
      const val = row[c.key];
      // Prevent formula payloads in string values; keep finite numbers verbatim except unsafe signs
      if (typeof val === 'number' && Number.isFinite(val)) {
        return String(val);
      }
      return escapeCsvCell(formatRawCell(val));
    });
    lines.push(cells.join(','));
  }
  return Buffer.from(`\uFEFF${lines.join('\r\n')}`, 'utf8');
}

function renderXlsxBuffer(
  report: ReportDefinitionMeta,
  organizationName: string,
  kpis: ReportKpiMetric[],
  rows: ReportTableRow[],
): Buffer {
  const sheetRows: string[] = [];
  let rowNum = 1;

  const emitTextRow = (cells: Array<string | number | boolean | null | undefined>) => {
    const cellXml = cells
      .map((val, colIdx) => {
        const ref = `${columnIndexToExcelCol(colIdx)}${rowNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" t="n"><v>${val}</v></c>`;
        }
        const safe = neutralizeSpreadsheetString(
          val === null || val === undefined
            ? ''
            : typeof val === 'boolean'
              ? val
                ? 'YES'
                : 'NO'
              : String(val),
        );
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safe)}</t></is></c>`;
      })
      .join('');
    sheetRows.push(`<row r="${rowNum}">${cellXml}</row>`);
    rowNum += 1;
  };

  emitTextRow([`${organizationName} — ${report.title}`]);
  if (kpis.length > 0) {
    emitTextRow(kpis.map((k) => `${k.label}: ${k.displayValue}`));
  }
  emitTextRow(report.columns.map((c) => c.label));
  for (const row of rows) {
    emitTextRow(report.columns.map((c) => row[c.key]));
  }

  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${sheetRows.join('')}</sheetData>` +
    '</worksheet>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  return buildZipArchive([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', content: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRelsXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheetXml, 'utf8') },
  ]);
}

async function renderPdfBuffer(
  report: ReportDefinitionMeta,
  organizationName: string,
  kpis: ReportKpiMetric[],
  rows: ReportTableRow[],
  generatedAtIso: string,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(14).fillColor('#1E1F22').text(organizationName, { continued: false });
    doc.fontSize(11).fillColor('#5C5F66').text(report.title);
    doc.fontSize(8).text(`Generated: ${generatedAtIso} | Rows exported: ${rows.length}`);
    doc.moveDown(0.5);

    if (kpis.length > 0) {
      doc
        .fontSize(9)
        .fillColor('#1E1F22')
        .text(kpis.map((k) => `${k.label}: ${k.displayValue}`).join('   |   '));
      doc.moveDown(0.5);
    }

    const visibleCols = report.columns.slice(0, 8);
    const colWidth = Math.floor((doc.page.width - 64) / Math.max(1, visibleCols.length));

    const renderRow = (values: string[], isHeader: boolean) => {
      if (doc.y > doc.page.height - 48) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin: 32 });
      }
      const startY = doc.y;
      doc.font(isHeader ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor('#1E1F22');
      visibleCols.forEach((_, idx) => {
        const x = 32 + idx * colWidth;
        const text = (values[idx] ?? '').slice(0, 34);
        doc.text(text, x, startY, { width: colWidth - 4, lineBreak: false, ellipsis: true });
      });
      doc.y = startY + 13;
    };

    renderRow(
      visibleCols.map((c) => c.label),
      true,
    );
    for (const row of rows) {
      renderRow(
        visibleCols.map((c) => {
          const val = row[c.key];
          if (val === null || val === undefined) return '—';
          if (typeof val === 'boolean') return val ? 'YES' : 'NO';
          return String(val);
        }),
        false,
      );
    }

    doc.end();
  });
}

export async function generateReportExportFile(input: {
  report: ReportDefinitionMeta;
  format: ExportFormat;
  organizationName: string;
  kpis: ReportKpiMetric[];
  rows: ReportTableRow[];
  generatedAtIso: string;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  contentDisposition: string;
}> {
  const datePart = input.generatedAtIso.slice(0, 10);
  const safeBase = input.report.reportKey.replace(/[^a-z0-9_-]/gi, '_');

  if (input.format === 'csv') {
    const buffer = renderCsvBuffer(input.report.columns, input.rows);
    const fileName = `${safeBase}_${datePart}.csv`;
    return {
      buffer,
      mimeType: 'text/csv; charset=utf-8',
      fileName,
      contentDisposition: buildSafeContentDisposition(fileName),
    };
  }

  if (input.format === 'xlsx') {
    const buffer = renderXlsxBuffer(input.report, input.organizationName, input.kpis, input.rows);
    const fileName = `${safeBase}_${datePart}.xlsx`;
    return {
      buffer,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName,
      contentDisposition: buildSafeContentDisposition(fileName),
    };
  }

  const buffer = await renderPdfBuffer(
    input.report,
    input.organizationName,
    input.kpis,
    input.rows,
    input.generatedAtIso,
  );
  const fileName = `${safeBase}_${datePart}.pdf`;
  return {
    buffer,
    mimeType: 'application/pdf',
    fileName,
    contentDisposition: buildSafeContentDisposition(fileName),
  };
}
