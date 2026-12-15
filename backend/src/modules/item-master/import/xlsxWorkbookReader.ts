import path from 'node:path';
import zlib from 'node:zlib';
import { ApiError } from '../../../utils/ApiError.js';

export interface ParsedExcelCell {
  ref: string;
  row: number;
  col: string;
  colIndex: number;
  type: string;
  hasFormula: boolean;
  rawValue: string;
  displayValue: string;
  numFmtId: number | null;
  formatCode: string | null;
}

export interface ParsedExcelSheet {
  name: string;
  merges: string[];
  rows: Map<number, Map<number, ParsedExcelCell>>;
  maxRow: number;
  maxCol: number;
}

export interface ParsedExcelWorkbook {
  date1904: boolean;
  sheets: Map<string, ParsedExcelSheet>;
}

const MAX_ZIP_ENTRIES = 500;
const MAX_ENTRY_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB per XML entry
const MAX_TOTAL_UNCOMPRESSED_BYTES = 32 * 1024 * 1024; // 32 MB total across workbook
const MAX_SHARED_STRINGS = 200_000;

const BUILTIN_DATE_NUMFMT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57,
]);

export function isExcelDateFormat(numFmtId: number | null, formatCode: string | null): boolean {
  if (numFmtId !== null && BUILTIN_DATE_NUMFMT_IDS.has(numFmtId)) {
    return true;
  }
  if (!formatCode) return false;
  const cleaned = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase();
  return /[dmy]/.test(cleaned) && !/^[0#.,]+$/.test(cleaned);
}

function assertSafeXml(xml: string, entryName: string): void {
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) {
    throw ApiError.badRequest(
      `Unsafe XML declaration (DOCTYPE/ENTITY) detected in ${entryName}`,
    );
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrText)) !== null) {
    attrs[match[1]!] = decodeXmlEntities(match[2]!);
  }
  return attrs;
}

export function colLettersToIndex(col: string): number {
  let idx = 0;
  for (let i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64);
  }
  return idx;
}

export function parseCellRef(ref: string): { col: string; colIndex: number; row: number } {
  const match = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!match) {
    throw ApiError.badRequest(`Invalid Excel cell reference: ${ref}`);
  }
  const col = match[1]!.toUpperCase();
  const row = Number.parseInt(match[2]!, 10);
  return { col, colIndex: colLettersToIndex(col), row };
}

/**
 * Extracts entries from a PKZIP buffer using the Central Directory with strict bounds,
 * ZIP64 sentinel rejection, path traversal checks, and ZIP bomb decompression limits.
 */
function extractZipEntries(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw ApiError.badRequest('Invalid .xlsx file: not a valid ZIP archive');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw ApiError.badRequest('Invalid .xlsx file: missing ZIP end-of-central-directory');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0xffff ||
    centralDirSize === 0xffffffff ||
    centralDirOffset === 0xffffffff
  ) {
    throw ApiError.badRequest('ZIP64 archives are not supported');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw ApiError.badRequest(`Workbook contains too many ZIP entries (max ${MAX_ZIP_ENTRIES})`);
  }
  if (centralDirOffset >= eocdOffset || centralDirOffset + centralDirSize > eocdOffset) {
    throw ApiError.badRequest('Invalid .xlsx file: corrupt ZIP central directory bounds');
  }

  const entries = new Map<string, Buffer>();
  let totalUncompressedBytes = 0;
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > eocdOffset || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw ApiError.badRequest('Invalid .xlsx file: corrupt ZIP central directory');
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw ApiError.badRequest('ZIP64 entries are not supported');
    }

    if (cursor + 46 + fileNameLen + extraLen + commentLen > eocdOffset) {
      throw ApiError.badRequest('Invalid .xlsx file: truncated ZIP central directory entry');
    }

    const fileName = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString('utf8');
    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;

    if (fileName.includes('..') || path.posix.isAbsolute(fileName)) {
      throw ApiError.badRequest(`Unsafe ZIP entry path: ${fileName}`);
    }

    if (uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES) {
      throw ApiError.badRequest(`ZIP entry "${fileName}" exceeds maximum decompressed size limit`);
    }

    if (
      localHeaderOffset + 30 > centralDirOffset ||
      buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw ApiError.badRequest('Invalid .xlsx file: corrupt ZIP local header');
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataStart > centralDirOffset || dataStart + compressedSize > centralDirOffset) {
      throw ApiError.badRequest('Invalid .xlsx file: ZIP entry data exceeds archive bounds');
    }

    const compressedSlice = buffer.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;

    if (compressionMethod === 0) {
      data = compressedSlice;
    } else if (compressionMethod === 8) {
      try {
        data = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES,
        });
      } catch {
        throw ApiError.badRequest(
          `ZIP entry "${fileName}" failed decompression or exceeded safe size limits`,
        );
      }
    } else {
      throw ApiError.badRequest(
        `Unsupported ZIP compression method (${compressionMethod}) in .xlsx file`,
      );
    }

    totalUncompressedBytes += data.length;
    if (totalUncompressedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw ApiError.badRequest('Workbook exceeds maximum total decompressed size limit');
    }

    entries.set(fileName, data);
  }

  return entries;
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  assertSafeXml(xml, 'xl/sharedStrings.xml');
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    if (strings.length >= MAX_SHARED_STRINGS) {
      throw ApiError.badRequest('Workbook sharedStrings table exceeds safe entry limit');
    }
    const inner = siMatch[1]!;
    const tParts: string[] = [];
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      tParts.push(decodeXmlEntities(tMatch[1]!));
    }
    strings.push(tParts.join(''));
  }
  return strings;
}

function parseStyles(xml: string | undefined): Array<{ numFmtId: number; formatCode: string | null }> {
  if (!xml) return [];
  assertSafeXml(xml, 'xl/styles.xml');
  const customFmts = new Map<number, string>();
  const numFmtRegex = /<numFmt\b([^>]*)\/?>/g;
  let nfMatch: RegExpExecArray | null;
  while ((nfMatch = numFmtRegex.exec(xml)) !== null) {
    const attrs = parseAttributes(nfMatch[1]!);
    if (attrs.numFmtId && attrs.formatCode !== undefined) {
      customFmts.set(Number.parseInt(attrs.numFmtId, 10), attrs.formatCode);
    }
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!cellXfsMatch) return [];

  const xfs: Array<{ numFmtId: number; formatCode: string | null }> = [];
  const xfRegex = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let xfMatch: RegExpExecArray | null;
  while ((xfMatch = xfRegex.exec(cellXfsMatch[1]!)) !== null) {
    const attrs = parseAttributes(xfMatch[1]!);
    const numFmtId = attrs.numFmtId ? Number.parseInt(attrs.numFmtId, 10) : 0;
    xfs.push({
      numFmtId,
      formatCode: customFmts.get(numFmtId) ?? null,
    });
  }
  return xfs;
}

function formatNumericWithLeadingZeroPattern(rawValue: string, formatCode: string | null): string {
  if (!formatCode) return rawValue;
  const cleaned = formatCode.replace(/"[^"]*"/g, '').trim();
  if (/^0+$/.test(cleaned) && /^\d+$/.test(rawValue)) {
    return rawValue.padStart(cleaned.length, '0');
  }
  return rawValue;
}

function resolveSafeWorksheetTarget(rawTarget: string): string {
  const cleaned = rawTarget.replace(/\\/g, '/').trim();
  if (!cleaned || cleaned.includes('..')) {
    throw ApiError.badRequest(`Unsafe worksheet relationship target: ${rawTarget}`);
  }
  const joined = cleaned.startsWith('/') ? cleaned.slice(1) : cleaned.startsWith('xl/') ? cleaned : `xl/${cleaned}`;
  const normalized = path.posix.normalize(joined);
  if (!normalized.startsWith('xl/') || normalized.includes('..')) {
    throw ApiError.badRequest(`Worksheet relationship target escapes xl/: ${rawTarget}`);
  }
  return normalized;
}

function parseWorksheet(
  name: string,
  xml: string,
  sharedStrings: readonly string[],
  styles: ReadonlyArray<{ numFmtId: number; formatCode: string | null }>,
): ParsedExcelSheet {
  assertSafeXml(xml, name);

  let maxRow = 0;
  let maxCol = 0;

  const merges: string[] = [];
  const mergeRegex = /<mergeCell\b([^>]*)\/?>/g;
  let mMatch: RegExpExecArray | null;
  while ((mMatch = mergeRegex.exec(xml)) !== null) {
    const attrs = parseAttributes(mMatch[1]!);
    if (attrs.ref) {
      merges.push(attrs.ref);
      const parts = attrs.ref.split(':');
      if (parts[1]) {
        const end = parseCellRef(parts[1]);
        if (end.row > maxRow) maxRow = end.row;
        if (end.colIndex > maxCol) maxCol = end.colIndex;
      }
    }
  }

  const rows = new Map<number, Map<number, ParsedExcelCell>>();
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let cMatch: RegExpExecArray | null;
  while ((cMatch = cellRegex.exec(xml)) !== null) {
    const attrs = parseAttributes(cMatch[1]!);
    const body = cMatch[2] ?? '';
    if (!attrs.r) continue;

    const { col, colIndex, row } = parseCellRef(attrs.r);
    const type = attrs.t ?? 'n';
    const hasFormula = /<f\b/i.test(body);
    const styleIdx = attrs.s !== undefined ? Number.parseInt(attrs.s, 10) : null;
    const style = styleIdx !== null ? styles[styleIdx] ?? null : null;
    const numFmtId = style?.numFmtId ?? null;
    const formatCode = style?.formatCode ?? null;

    let rawValue = '';
    if (type === 'inlineStr') {
      const tParts: string[] = [];
      const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRegex.exec(body)) !== null) {
        tParts.push(decodeXmlEntities(tMatch[1]!));
      }
      rawValue = tParts.join('');
    } else {
      const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
      if (vMatch) {
        rawValue = decodeXmlEntities(vMatch[1]!);
      }
    }

    let displayValue = rawValue;
    if (type === 's') {
      const idx = Number.parseInt(rawValue, 10);
      displayValue = Number.isInteger(idx) ? (sharedStrings[idx] ?? '') : '';
    } else if (type === 'b') {
      displayValue = rawValue === '1' ? 'TRUE' : 'FALSE';
    } else if (type === 'n') {
      displayValue = formatNumericWithLeadingZeroPattern(rawValue, formatCode);
    }

    if (!rows.has(row)) {
      rows.set(row, new Map());
    }
    rows.get(row)!.set(colIndex, {
      ref: attrs.r,
      row,
      col,
      colIndex,
      type,
      hasFormula,
      rawValue,
      displayValue,
      numFmtId,
      formatCode,
    });

    if (row > maxRow) maxRow = row;
    if (colIndex > maxCol) maxCol = colIndex;
  }

  return { name, merges, rows, maxRow, maxCol };
}

export function readXlsxWorkbook(buffer: Buffer): ParsedExcelWorkbook {
  const entries = extractZipEntries(buffer);
  const workbookXml = entries.get('xl/workbook.xml')?.toString('utf8');
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8');

  if (!workbookXml || !relsXml) {
    throw ApiError.badRequest('Invalid .xlsx file: missing workbook metadata');
  }

  assertSafeXml(workbookXml, 'xl/workbook.xml');
  assertSafeXml(relsXml, 'xl/_rels/workbook.xml.rels');

  const wbPrMatch = /<workbookPr\b([^>]*)\/?>/.exec(workbookXml);
  const wbPrAttrs = wbPrMatch ? parseAttributes(wbPrMatch[1]!) : {};
  const date1904 = wbPrAttrs.date1904 === '1' || wbPrAttrs.date1904?.toLowerCase() === 'true';

  const relTargets = new Map<string, string>();
  const relRegex = /<Relationship\b([^>]*)\/?>/g;
  let rMatch: RegExpExecArray | null;
  while ((rMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = parseAttributes(rMatch[1]!);
    if (attrs.Id && attrs.Target) {
      relTargets.set(attrs.Id, resolveSafeWorksheetTarget(attrs.Target));
    }
  }

  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml')?.toString('utf8'));
  const styles = parseStyles(entries.get('xl/styles.xml')?.toString('utf8'));

  const sheets = new Map<string, ParsedExcelSheet>();
  const sheetRegex = /<sheet\b([^>]*)\/?>/g;
  let sMatch: RegExpExecArray | null;
  while ((sMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseAttributes(sMatch[1]!);
    const sheetName = attrs.name;
    const rId = attrs['r:id'];
    if (!sheetName || !rId) continue;
    const target = relTargets.get(rId);
    if (!target) continue;
    const sheetXml = entries.get(target)?.toString('utf8');
    if (!sheetXml) continue;
    sheets.set(sheetName, parseWorksheet(sheetName, sheetXml, sharedStrings, styles));
  }

  if (sheets.size === 0) {
    throw ApiError.badRequest('Invalid .xlsx file: no readable worksheets found');
  }

  return { date1904, sheets };
}
