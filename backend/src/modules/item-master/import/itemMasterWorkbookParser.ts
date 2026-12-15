import { ApiError } from '../../../utils/ApiError.js';
import { isPositiveWeightDecimal, isValidIsoCalendarDate } from '../parts/parts.validation.js';
import {
  isExcelDateFormat,
  parseCellRef,
  type ParsedExcelCell,
  type ParsedExcelSheet,
  type ParsedExcelWorkbook,
} from './xlsxWorkbookReader.js';

export interface ParsedRawMaterialGroup {
  excelRow: number;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  sizes: Array<{
    excelRow: number;
    sizeLabel: string;
    normalizedSize: string;
  }>;
  suppliers: Array<{
    excelRow: number;
    rawSupplierText: string;
  }>;
  warnings: string[];
}

export interface ParsedPartRow {
  excelRow: number;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  rawMaterialSize: string;
  materialGrade: string;
  weightPerPieceKg: string;
  warnings: string[];
  errors: string[];
}

export interface ParsedItemMasterWorkbook {
  materials: ParsedRawMaterialGroup[];
  parts: ParsedPartRow[];
}

interface MergeRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ');
}

function normalizeMultilineText(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/[ \t]+/g, ' '))
    .filter((line) => line.length > 0)
    .join('\n');
}

function parseMerges(merges: readonly string[]): MergeRange[] {
  return merges
    .map((ref) => {
      const [startRef, endRef] = ref.split(':');
      if (!startRef || !endRef) return null;
      const s = parseCellRef(startRef);
      const e = parseCellRef(endRef);
      return {
        startRow: s.row,
        endRow: e.row,
        startCol: s.colIndex,
        endCol: e.colIndex,
      };
    })
    .filter((m): m is MergeRange => m !== null);
}

function getEffectiveCell(
  sheet: ParsedExcelSheet,
  merges: readonly MergeRange[],
  row: number,
  colIndex: number,
): ParsedExcelCell | null {
  const direct = sheet.rows.get(row)?.get(colIndex);
  if (direct && direct.displayValue.trim().length > 0) {
    return direct;
  }
  const merge = merges.find(
    (m) => row >= m.startRow && row <= m.endRow && colIndex >= m.startCol && colIndex <= m.endCol,
  );
  if (merge) {
    return sheet.rows.get(merge.startRow)?.get(merge.startCol) ?? null;
  }
  return direct ?? null;
}

function getDirectCellText(sheet: ParsedExcelSheet, row: number, colIndex: number): string {
  return sheet.rows.get(row)?.get(colIndex)?.displayValue ?? '';
}

function isRawMaterialHeaderRow(sheet: ParsedExcelSheet, row: number): boolean {
  const colA = normalizeWhitespace(getDirectCellText(sheet, row, 1)).toUpperCase();
  const colB = normalizeWhitespace(getDirectCellText(sheet, row, 2)).toUpperCase();
  const colC = normalizeWhitespace(getDirectCellText(sheet, row, 3)).toUpperCase();
  const colD = normalizeWhitespace(getDirectCellText(sheet, row, 4)).toUpperCase();

  return (
    colA === 'RM GRADE' &&
    colB.startsWith('MATERIAL NO') &&
    (colC === 'MATERIAL DESCRIPTION' || colC === 'MATERIAL DISCRIPTION') &&
    (colD === 'RM SIZE' || colD === 'RM SIZE (MM)')
  );
}

export function parseExcelDateCell(
  cell: ParsedExcelCell | null,
  date1904 = false,
): {
  value: string | null;
  error?: string;
} {
  if (!cell) return { value: null };
  if (cell.hasFormula && !cell.rawValue.trim()) {
    return { value: null, error: 'Formula date cell is missing cached value' };
  }
  const text = normalizeWhitespace(cell.displayValue);
  if (!text) return { value: null };

  // 1. Text DD.MM.YY or DD.MM.YYYY
  const dmyMatch = /^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/.exec(text);
  if (dmyMatch) {
    const day = dmyMatch[1]!;
    const month = dmyMatch[2]!;
    const yearRaw = dmyMatch[3]!;
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
    const iso = `${year}-${month}-${day}`;
    if (!isValidIsoCalendarDate(iso)) {
      return { value: null, error: `Invalid calendar date "${text}"` };
    }
    return { value: iso };
  }

  // 2. ISO YYYY-MM-DD (or cell type 'd')
  const isoMatch = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/.exec(text);
  if (isoMatch) {
    const iso = isoMatch[1]!;
    if (!isValidIsoCalendarDate(iso)) {
      return { value: null, error: `Invalid calendar date "${text}"` };
    }
    return { value: iso };
  }

  // 3. Excel numeric serial date (1900 or 1904 system, UTC, zero timezone shift)
  if (
    (cell.type === 'n' || isExcelDateFormat(cell.numFmtId, cell.formatCode)) &&
    /^\d+(?:\.\d+)?$/.test(cell.rawValue.trim())
  ) {
    const serial = Math.floor(Number.parseFloat(cell.rawValue.trim()));
    if (serial < 1 || serial > 2958465) {
      return { value: null, error: `Out-of-range Excel date serial "${text}"` };
    }
    const utcMs = date1904
      ? Date.UTC(1904, 0, 1) + serial * 86_400_000
      : Date.UTC(1899, 11, 31) + (serial > 59 ? serial - 1 : serial) * 86_400_000;
    const d = new Date(utcMs);
    const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate(),
    ).padStart(2, '0')}`;
    return { value: iso };
  }

  return { value: null, error: `Unrecognized drawing revision date format "${text}"` };
}

export function parseWeightDecimalCell(cell: ParsedExcelCell | null): {
  value: string | null;
  error?: string;
} {
  if (!cell) return { value: null, error: 'Weight per piece is required' };
  if (cell.hasFormula && !cell.rawValue.trim()) {
    return { value: null, error: 'Formula weight cell is missing cached value' };
  }
  const raw = normalizeWhitespace(cell.displayValue);
  if (!raw) return { value: null, error: 'Weight per piece is required' };

  // Normalize simple numeric representations without float rounding where possible
  const cleaned = raw.replace(/,/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return { value: null, error: `Invalid weight value "${raw}"` };
  }
  const [intPart, fracPart = ''] = cleaned.split('.');
  const trimmedFrac = fracPart.slice(0, 4);
  const candidate = trimmedFrac.length > 0 ? `${intPart}.${trimmedFrac}` : intPart!;
  if (fracPart.length > 4) {
    return {
      value: null,
      error: `Weight "${raw}" exceeds 4 decimal places (numeric(12,4))`,
    };
  }
  if (!isPositiveWeightDecimal(candidate)) {
    return { value: null, error: `Weight "${raw}" must be greater than zero` };
  }
  return { value: candidate };
}

function parseRawMaterialDataSheet(sheet: ParsedExcelSheet): ParsedRawMaterialGroup[] {
  const merges = parseMerges(sheet.merges);
  const groups: ParsedRawMaterialGroup[] = [];

  let currentHeaderRow = 0;
  let currentGroup: ParsedRawMaterialGroup | null = null;
  let currentEndRow = 0;

  const finalizeGroup = (group: ParsedRawMaterialGroup | null, startRow: number, endRow: number) => {
    if (!group) return;

    // Extract supplier blocks from Column E (col 5):
    // Case 1: Merged cell starting on headerRow (e.g. E43:E50, E52:E59) or first data row
    const seenSupplierTexts = new Set<string>();
    const headerMerge = merges.find(
      (m) =>
        m.startCol === 5 &&
        m.endCol === 5 &&
        (m.startRow === currentHeaderRow || (m.startRow >= startRow && m.startRow <= endRow)),
    );
    if (headerMerge) {
      const mergedText = normalizeMultilineText(
        getDirectCellText(sheet, headerMerge.startRow, 5),
      );
      if (mergedText) {
        seenSupplierTexts.add(mergedText);
        group.suppliers.push({
          excelRow: headerMerge.startRow,
          rawSupplierText: mergedText,
        });
      }
    }

    // Case 2: Unmerged consecutive multi-row supplier lines in Column E (e.g. E4:E7)
    let blockLines: string[] = [];
    let blockStartRow = 0;
    const flushLines = () => {
      if (blockLines.length === 0) return;
      const combined = blockLines.join('\n');
      if (!seenSupplierTexts.has(combined)) {
        seenSupplierTexts.add(combined);
        group.suppliers.push({
          excelRow: blockStartRow,
          rawSupplierText: combined,
        });
      }
      blockLines = [];
      blockStartRow = 0;
    };

    for (let r = startRow; r <= endRow; r++) {
      const insideHeaderMerge =
        headerMerge && r >= headerMerge.startRow && r <= headerMerge.endRow;
      if (insideHeaderMerge) continue;

      const line = normalizeWhitespace(getDirectCellText(sheet, r, 5));
      if (line) {
        if (blockLines.length === 0) blockStartRow = r;
        blockLines.push(line);
      } else {
        flushLines();
      }
    }
    flushLines();

    groups.push(group);
  };

  for (let r = 1; r <= sheet.maxRow; r++) {
    if (isRawMaterialHeaderRow(sheet, r)) {
      finalizeGroup(currentGroup, currentGroup?.excelRow ?? r, currentEndRow);
      currentHeaderRow = r;
      currentGroup = null;
      currentEndRow = r;
      continue;
    }

    const gradeCell = getEffectiveCell(sheet, merges, r, 1);
    const numCell = getEffectiveCell(sheet, merges, r, 2);
    const descCell = getEffectiveCell(sheet, merges, r, 3);
    const sizeCell = sheet.rows.get(r)?.get(4) ?? null;

    const gradeText = normalizeWhitespace(gradeCell?.displayValue ?? '');
    const numText = normalizeWhitespace(numCell?.displayValue ?? '') || null;
    const descText = normalizeMultilineText(descCell?.displayValue ?? '') || null;
    const sizeText = normalizeWhitespace(sizeCell?.displayValue ?? '');

    if (!gradeText && !sizeText) {
      // Blank separator row or trailing empty row
      continue;
    }

    if (gradeText && (!currentGroup || currentGroup.materialGrade !== gradeText)) {
      if (currentGroup) {
        finalizeGroup(currentGroup, currentGroup.excelRow, currentEndRow);
      }
      currentGroup = {
        excelRow: r,
        materialGrade: gradeText,
        materialNumber: numText,
        description: descText,
        sizes: [],
        suppliers: [],
        warnings: [],
      };
    }

    currentEndRow = r;

    if (currentGroup && sizeText) {
      currentGroup.sizes.push({
        excelRow: r,
        sizeLabel: sizeText,
        normalizedSize: sizeText,
      });
    } else if (currentGroup && !sizeText) {
      currentGroup.warnings.push(`Row ${r}: blank trailing size cell ignored`);
    }
  }

  if (currentGroup) {
    finalizeGroup(currentGroup, currentGroup.excelRow, currentEndRow);
  }

  return groups;
}

function findPartsHeaderRow(sheet: ParsedExcelSheet): {
  headerRow: number;
  colMap: {
    serial: number;
    partNumber: number;
    drawingRev: number;
    drawingRevDate: number;
    codeNumber: number;
    partDescription: number;
    rawMaterialSize: number;
    materialGrade: number;
    weightPerPieceKg: number;
  };
} {
  for (let r = 1; r <= Math.min(sheet.maxRow, 10); r++) {
    const rowCells = sheet.rows.get(r);
    if (!rowCells) continue;

    let partNumberCol = 0;
    let descCol = 0;
    let gradeCol = 0;
    let sizeCol = 0;
    let weightCol = 0;
    let serialCol = 1;
    let revCol = 3;
    let revDateCol = 4;
    let codeCol = 5;

    for (const [colIdx, cell] of rowCells.entries()) {
      const h = normalizeWhitespace(cell.displayValue).toUpperCase();
      if (h.startsWith('SR')) serialCol = colIdx;
      else if (h.includes('PART NO')) partNumberCol = colIdx;
      else if (h.includes('DRAWING REV. DATE') || h.includes('REV. DATE')) revDateCol = colIdx;
      else if (h.includes('DRAWING REV')) revCol = colIdx;
      else if (h.includes('CODE NO')) codeCol = colIdx;
      else if (h.includes('PART DESCRIPTION') || h.includes('PART NAME')) descCol = colIdx;
      else if (h.includes('RAW MATERIAL SIZE')) sizeCol = colIdx;
      else if (h.includes('MATERIAL GRADE')) gradeCol = colIdx;
      else if (h.includes('WEIGHT')) weightCol = colIdx;
    }

    if (partNumberCol && descCol && gradeCol && sizeCol && weightCol) {
      return {
        headerRow: r,
        colMap: {
          serial: serialCol,
          partNumber: partNumberCol,
          drawingRev: revCol,
          drawingRevDate: revDateCol,
          codeNumber: codeCol,
          partDescription: descCol,
          rawMaterialSize: sizeCol,
          materialGrade: gradeCol,
          weightPerPieceKg: weightCol,
        },
      };
    }
  }

  throw ApiError.badRequest(
    'Invalid LIST OF PARTS worksheet: required column headers not found',
  );
}

function parsePartsSheet(sheet: ParsedExcelSheet, date1904: boolean): ParsedPartRow[] {
  const { headerRow, colMap } = findPartsHeaderRow(sheet);
  const parts: ParsedPartRow[] = [];

  for (let r = headerRow + 1; r <= sheet.maxRow; r++) {
    const rowCells = sheet.rows.get(r);
    if (!rowCells) continue;

    const partNumber = normalizeWhitespace(rowCells.get(colMap.partNumber)?.displayValue ?? '');
    const partDescription = normalizeWhitespace(
      rowCells.get(colMap.partDescription)?.displayValue ?? '',
    );
    const rawMaterialSize = normalizeWhitespace(
      rowCells.get(colMap.rawMaterialSize)?.displayValue ?? '',
    );
    const materialGrade = normalizeWhitespace(
      rowCells.get(colMap.materialGrade)?.displayValue ?? '',
    );

    const anyNonEmpty = Array.from(rowCells.values()).some(
      (c) => normalizeWhitespace(c.displayValue).length > 0,
    );
    if (!anyNonEmpty) continue;

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!partNumber) errors.push('Part number is required');
    if (!partDescription) errors.push('Part description is required');
    if (!materialGrade) errors.push('Material grade is required');
    if (!rawMaterialSize) errors.push('Raw material size is required');

    const dateRes = parseExcelDateCell(rowCells.get(colMap.drawingRevDate) ?? null, date1904);
    if (dateRes.error) errors.push(dateRes.error);

    const weightRes = parseWeightDecimalCell(rowCells.get(colMap.weightPerPieceKg) ?? null);
    if (weightRes.error) errors.push(weightRes.error);

    const serialNumber =
      normalizeWhitespace(rowCells.get(colMap.serial)?.displayValue ?? '') || null;
    const drawingRevision =
      normalizeWhitespace(rowCells.get(colMap.drawingRev)?.displayValue ?? '') || null;
    const codeNumber =
      normalizeWhitespace(rowCells.get(colMap.codeNumber)?.displayValue ?? '') || null;

    parts.push({
      excelRow: r,
      serialNumber,
      partNumber,
      drawingRevision,
      drawingRevisionDate: dateRes.value,
      codeNumber,
      partDescription,
      rawMaterialSize,
      materialGrade,
      weightPerPieceKg: weightRes.value ?? '0',
      warnings,
      errors,
    });
  }

  return parts;
}

export function parseItemMasterWorkbook(workbook: ParsedExcelWorkbook): ParsedItemMasterWorkbook {
  const rawMaterialSheet = workbook.sheets.get('RAW MATERIAL DATA');
  if (!rawMaterialSheet) {
    throw ApiError.badRequest('Workbook is missing required worksheet: "RAW MATERIAL DATA"');
  }

  const partsSheet = workbook.sheets.get('LIST OF PARTS');
  if (!partsSheet) {
    throw ApiError.badRequest('Workbook is missing required worksheet: "LIST OF PARTS"');
  }

  const materials = parseRawMaterialDataSheet(rawMaterialSheet);
  if (materials.length === 0) {
    throw ApiError.badRequest('Worksheet "RAW MATERIAL DATA" contains no material records');
  }

  const parts = parsePartsSheet(partsSheet, workbook.date1904);
  if (parts.length === 0) {
    throw ApiError.badRequest('Worksheet "LIST OF PARTS" contains no part records');
  }

  return { materials, parts };
}
