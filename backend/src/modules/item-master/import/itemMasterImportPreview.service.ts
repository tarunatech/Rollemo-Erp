import { ApiError } from '../../../utils/ApiError.js';
import {
  importPreviewStore as defaultPreviewStore,
  type ImportPreviewStoreContract,
} from './importPreviewStore.js';
import {
  itemMasterImportReadRepository,
  type ExistingPartRow,
  type ExistingRawMaterialRow,
  type ExistingRawMaterialSizeRow,
  type ExistingVendorMatchRow,
  type ItemMasterImportReadRepositoryContract,
} from './itemMasterImport.repository.js';
import {
  parseItemMasterWorkbook,
  type ParsedItemMasterWorkbook,
} from './itemMasterWorkbookParser.js';
import { readXlsxWorkbook } from './xlsxWorkbookReader.js';

export type PreviewRecordStatus =
  | 'READY_TO_INSERT'
  | 'UNCHANGED'
  | 'UPDATE_PENDING'
  | 'UPDATE_APPROVED'
  | 'KEEP_EXISTING'
  | 'REVIEW'
  | 'ERROR';

export type PreviewValidationStatus = 'VALID' | 'WARNING' | 'ERROR';

export interface PreviewMaterialItem {
  recordKey: string;
  sourceSheet: 'RAW MATERIAL DATA';
  excelRow: number;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  status: PreviewRecordStatus;
  validationStatus: PreviewValidationStatus;
  existingMaterialId: string | null;
  existingValues: Record<string, unknown> | null;
  incomingValues: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
  errors: string[];
}

export interface PreviewSizeItem {
  recordKey: string;
  sourceSheet: 'RAW MATERIAL DATA';
  excelRow: number;
  materialGrade: string;
  sizeLabel: string;
  normalizedSize: string;
  status: PreviewRecordStatus;
  validationStatus: PreviewValidationStatus;
  existingMaterialId: string | null;
  existingSizeId: string | null;
  existingValues: Record<string, unknown> | null;
  incomingValues: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
  errors: string[];
}

export interface PreviewSupplierItem {
  recordKey: string;
  sourceSheet: 'RAW MATERIAL DATA';
  excelRow: number;
  materialGrade: string;
  rawMaterialSizeId: null;
  rawSupplierText: string;
  extractedGstin: string | null;
  extractedName: string;
  proposedMatchStatus: 'VERIFIED' | 'NEEDS_REVIEW';
  matchedVendor: {
    id: string;
    vendorCode: string;
    displayName: string;
    gstin: string | null;
  } | null;
  existingSupplierId: string | null;
  status: PreviewRecordStatus;
  validationStatus: PreviewValidationStatus;
  existingValues: Record<string, unknown> | null;
  incomingValues: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
  errors: string[];
}

export interface PreviewPartItem {
  recordKey: string;
  sourceSheet: 'LIST OF PARTS';
  excelRow: number;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  materialGradeInput: string;
  rawMaterialSizeInput: string;
  weightPerPieceKg: string;
  matchedMaterial: {
    id: string | null;
    materialGrade: string;
    matchType: 'EXACT' | 'ALIAS' | 'UNRESOLVED' | 'AMBIGUOUS';
  };
  matchedSize: {
    id: string | null;
    sizeLabel: string | null;
  };
  existingPartId: string | null;
  status: PreviewRecordStatus;
  validationStatus: PreviewValidationStatus;
  existingValues: Record<string, unknown> | null;
  incomingValues: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
  errors: string[];
}

export interface ImportPreviewSummary {
  totalMaterials: number;
  totalSizes: number;
  totalSuppliers: number;
  totalParts: number;
  readyToInsertCount: number;
  unchangedCount: number;
  updatePendingCount: number;
  updateApprovedCount: number;
  keepExistingCount: number;
  reviewCount: number;
  errorCount: number;
}

export interface FullImportPreviewData {
  duplicatePolicy: {
    newValid: 'READY_TO_INSERT';
    identicalExisting: 'UNCHANGED';
    changedExisting: 'UPDATE_PENDING';
    ambiguous: 'REVIEW';
    invalid: 'ERROR';
  };
  summary: ImportPreviewSummary;
  materials: PreviewMaterialItem[];
  sizes: PreviewSizeItem[];
  suppliers: PreviewSupplierItem[];
  parts: PreviewPartItem[];
}

export interface ImportPreviewResponse {
  previewToken: string;
  expiresAt: Date;
  originalFilename: string;
  duplicatePolicy: FullImportPreviewData['duplicatePolicy'];
  summary: ImportPreviewSummary;
  materials: PreviewMaterialItem[];
  sizes: PreviewSizeItem[];
  suppliers: PreviewSupplierItem[];
  parts: PreviewPartItem[];
  truncated: boolean;
}

export interface PreviewDecisionInput {
  recordKey: string;
  decision: 'UPDATE' | 'KEEP_EXISTING';
}

export interface ItemMasterImportPreviewDependencies {
  readRepo?: ItemMasterImportReadRepositoryContract;
  previewStore?: ImportPreviewStoreContract<FullImportPreviewData>;
  maxPreviewRowsPerSection?: number;
}

const GSTIN_EXTRACT_REGEX = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i;

function normalizeKey(value: string): string {
  return value.replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
}

function extractShortGradeAlias(grade: string): string | null {
  const idx = grade.indexOf('(');
  if (idx <= 0) return null;
  const prefix = normalizeKey(grade.slice(0, idx));
  return prefix.length > 0 ? prefix : null;
}

function extractSupplierIdentity(rawText: string): {
  extractedName: string;
  extractedGstin: string | null;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const firstLine = lines[0] ?? rawText.trim();
  const gstinMatch = GSTIN_EXTRACT_REGEX.exec(rawText);
  const extractedGstin = gstinMatch ? gstinMatch[1]!.toUpperCase() : null;

  const cleanedName = firstLine
    .replace(/GSTIN.*$/i, '')
    .replace(/\([^)]*\)\s*$/, '')
    .trim();

  return {
    extractedName: cleanedName || firstLine,
    extractedGstin,
  };
}

function matchVendorDeterministically(
  rawText: string,
  vendors: readonly ExistingVendorMatchRow[],
): {
  matched: ExistingVendorMatchRow | null;
  extractedName: string;
  extractedGstin: string | null;
  ambiguous?: boolean;
  warning?: string;
} {
  const { extractedName, extractedGstin } = extractSupplierIdentity(rawText);
  const activeVendors = vendors.filter((v) => v.status === 'ACTIVE');

  if (extractedGstin) {
    const gstinMatches = activeVendors.filter(
      (v) => v.gstin && v.gstin.trim().toUpperCase() === extractedGstin,
    );
    if (gstinMatches.length === 1) {
      return { matched: gstinMatches[0]!, extractedName, extractedGstin };
    }
    if (gstinMatches.length > 1) {
      return {
        matched: null,
        extractedName,
        extractedGstin,
        ambiguous: true,
        warning: `Multiple active vendors share GSTIN ${extractedGstin}`,
      };
    }
  }

  const normName = normalizeKey(extractedName);
  const displayMatches = activeVendors.filter((v) => normalizeKey(v.displayName) === normName);
  if (displayMatches.length === 1) {
    return { matched: displayMatches[0]!, extractedName, extractedGstin };
  }
  if (displayMatches.length > 1) {
    return {
      matched: null,
      extractedName,
      extractedGstin,
      ambiguous: true,
      warning: `Multiple active vendors match display name "${extractedName}"`,
    };
  }

  const legalMatches = activeVendors.filter((v) => normalizeKey(v.legalName) === normName);
  if (legalMatches.length === 1) {
    return { matched: legalMatches[0]!, extractedName, extractedGstin };
  }
  if (legalMatches.length > 1) {
    return {
      matched: null,
      extractedName,
      extractedGstin,
      ambiguous: true,
      warning: `Multiple active vendors match legal name "${extractedName}"`,
    };
  }

  return { matched: null, extractedName, extractedGstin };
}

function weightsEqual(a: string, b: string): boolean {
  const toScaled = (v: string) => {
    const [intP, fracP = ''] = v.trim().split('.');
    return BigInt(`${intP}${fracP.padEnd(4, '0').slice(0, 4)}`);
  };
  try {
    return toScaled(a) === toScaled(b);
  } catch {
    return a.trim() === b.trim();
  }
}

export function computePreviewSummary(data: {
  materials: readonly PreviewMaterialItem[];
  sizes: readonly PreviewSizeItem[];
  suppliers: readonly PreviewSupplierItem[];
  parts: readonly PreviewPartItem[];
}): ImportPreviewSummary {
  const all = [...data.materials, ...data.sizes, ...data.suppliers, ...data.parts];
  return {
    totalMaterials: data.materials.length,
    totalSizes: data.sizes.length,
    totalSuppliers: data.suppliers.length,
    totalParts: data.parts.length,
    readyToInsertCount: all.filter((i) => i.status === 'READY_TO_INSERT').length,
    unchangedCount: all.filter((i) => i.status === 'UNCHANGED').length,
    updatePendingCount: all.filter((i) => i.status === 'UPDATE_PENDING').length,
    updateApprovedCount: all.filter((i) => i.status === 'UPDATE_APPROVED').length,
    keepExistingCount: all.filter((i) => i.status === 'KEEP_EXISTING').length,
    reviewCount: all.filter((i) => i.status === 'REVIEW').length,
    errorCount: all.filter((i) => i.status === 'ERROR').length,
  };
}

export function applyDecisionsToPreviewData(
  data: FullImportPreviewData,
  decisions: readonly PreviewDecisionInput[],
): FullImportPreviewData {
  if (decisions.length === 0) return data;

  const byKey = new Map<
    string,
    PreviewMaterialItem | PreviewSizeItem | PreviewSupplierItem | PreviewPartItem
  >();
  for (const item of [...data.materials, ...data.sizes, ...data.suppliers, ...data.parts]) {
    byKey.set(item.recordKey, item);
  }

  const allowedDecisionStates = new Set<PreviewRecordStatus>([
    'UPDATE_PENDING',
    'UPDATE_APPROVED',
    'KEEP_EXISTING',
  ]);

  for (const d of decisions) {
    const target = byKey.get(d.recordKey);
    if (!target) {
      throw ApiError.badRequest(`Unknown preview recordKey: "${d.recordKey}"`);
    }
    if (!allowedDecisionStates.has(target.status)) {
      throw ApiError.badRequest(
        `Record "${d.recordKey}" is in status "${target.status}" and does not accept an update decision`,
      );
    }
    target.status = d.decision === 'UPDATE' ? 'UPDATE_APPROVED' : 'KEEP_EXISTING';
  }

  data.summary = computePreviewSummary(data);
  return data;
}

export function createItemMasterImportPreviewService(
  deps: ItemMasterImportPreviewDependencies = {},
) {
  const readRepo = deps.readRepo ?? itemMasterImportReadRepository;
  const previewStore =
    deps.previewStore ??
    (defaultPreviewStore as unknown as ImportPreviewStoreContract<FullImportPreviewData>);
  const maxPreviewRowsPerSection = deps.maxPreviewRowsPerSection ?? 50;

  return {
    async previewWorkbook(input: {
      buffer: Buffer;
      originalFilename: string;
      sha256Checksum: string;
      userId: string;
    }): Promise<ImportPreviewResponse> {
      const rawWorkbook = readXlsxWorkbook(input.buffer);
      const parsed: ParsedItemMasterWorkbook = parseItemMasterWorkbook(rawWorkbook);

      const gradeKeysSet = new Set<string>();
      const prefixTokensSet = new Set<string>();
      const partKeysSet = new Set<string>();
      const gstinsSet = new Set<string>();
      const supplierNamesSet = new Set<string>();

      for (const group of parsed.materials) {
        const gKey = normalizeKey(group.materialGrade);
        if (gKey) gradeKeysSet.add(gKey);
        const prefix = extractShortGradeAlias(group.materialGrade);
        if (prefix) prefixTokensSet.add(prefix);

        for (const sup of group.suppliers) {
          const { extractedName, extractedGstin } = extractSupplierIdentity(sup.rawSupplierText);
          if (extractedGstin) gstinsSet.add(extractedGstin);
          const normName = normalizeKey(extractedName);
          if (normName) supplierNamesSet.add(normName);
        }
      }

      for (const part of parsed.parts) {
        const gKey = normalizeKey(part.materialGrade);
        if (gKey) {
          gradeKeysSet.add(gKey);
          prefixTokensSet.add(gKey);
        }
        const pKey = normalizeKey(part.partNumber);
        if (pKey) partKeysSet.add(pKey);
      }

      const dbMaterials = await readRepo.findMaterialsForMatching(
        Array.from(gradeKeysSet),
        Array.from(prefixTokensSet),
      );
      const matchedMaterialIds = dbMaterials.map((m) => m.id);

      const [dbSizes, dbSuppliers, dbParts, dbVendors] = await Promise.all([
        readRepo.findSizesByMaterialIds(matchedMaterialIds),
        readRepo.findActiveSuppliersByMaterialIds(matchedMaterialIds),
        readRepo.findPartsByNormalizedPartNumbers(Array.from(partKeysSet)),
        readRepo.findActiveVendorsByGstinsOrNames({
          gstins: Array.from(gstinsSet),
          names: Array.from(supplierNamesSet),
        }),
      ]);

      const dbMaterialByKey = new Map<string, ExistingRawMaterialRow>();
      for (const m of dbMaterials) {
        dbMaterialByKey.set(normalizeKey(m.materialGrade), m);
      }

      const dbSizesByMaterialId = new Map<string, Map<string, ExistingRawMaterialSizeRow>>();
      for (const s of dbSizes) {
        if (!dbSizesByMaterialId.has(s.rawMaterialId)) {
          dbSizesByMaterialId.set(s.rawMaterialId, new Map());
        }
        dbSizesByMaterialId.get(s.rawMaterialId)!.set(normalizeKey(s.normalizedSize), s);
      }

      const dbPartByKey = new Map<string, ExistingPartRow>();
      for (const p of dbParts) {
        dbPartByKey.set(normalizeKey(p.partNumber), p);
      }

      interface ResolvedMaterialCandidate {
        grade: string;
        existingId: string | null;
        sizes: Set<string>;
        dbSizesMap: Map<string, ExistingRawMaterialSizeRow> | null;
      }

      const materialCandidatesByExactKey = new Map<string, ResolvedMaterialCandidate>();
      for (const m of dbMaterials) {
        materialCandidatesByExactKey.set(normalizeKey(m.materialGrade), {
          grade: m.materialGrade,
          existingId: m.id,
          sizes: new Set(Array.from(dbSizesByMaterialId.get(m.id)?.keys() ?? [])),
          dbSizesMap: dbSizesByMaterialId.get(m.id) ?? null,
        });
      }

      const previewMaterials: PreviewMaterialItem[] = [];
      const previewSizes: PreviewSizeItem[] = [];
      const previewSuppliers: PreviewSupplierItem[] = [];
      const previewParts: PreviewPartItem[] = [];

      const seenWorkbookGrades = new Set<string>();

      for (const group of parsed.materials) {
        const gradeKey = normalizeKey(group.materialGrade);
        const existingMat = dbMaterialByKey.get(gradeKey) ?? null;
        const warnings = [...group.warnings];
        const errors: string[] = [];

        if (seenWorkbookGrades.has(gradeKey)) {
          errors.push(`Duplicate material grade "${group.materialGrade}" within workbook`);
        }
        seenWorkbookGrades.add(gradeKey);

        const incomingValues = {
          materialGrade: group.materialGrade,
          materialNumber: group.materialNumber,
          description: group.description,
        };
        const existingValues = existingMat
          ? {
              materialGrade: existingMat.materialGrade,
              materialNumber: existingMat.materialNumber,
              description: existingMat.description,
            }
          : null;

        const changedFields: string[] = [];
        let status: PreviewRecordStatus = 'READY_TO_INSERT';
        let validationStatus: PreviewValidationStatus = warnings.length > 0 ? 'WARNING' : 'VALID';

        if (errors.length > 0) {
          status = 'ERROR';
          validationStatus = 'ERROR';
        } else if (existingMat) {
          if ((existingMat.materialNumber ?? null) !== group.materialNumber) {
            changedFields.push('materialNumber');
          }
          if ((existingMat.description ?? null) !== group.description) {
            changedFields.push('description');
          }
          if (changedFields.length === 0) {
            status = 'UNCHANGED';
          } else {
            status = 'UPDATE_PENDING';
            validationStatus = 'WARNING';
            warnings.push(
              `Existing raw material has changed fields: ${changedFields.join(', ')}`,
            );
          }
        }

        previewMaterials.push({
          recordKey: `mat:${group.excelRow}`,
          sourceSheet: 'RAW MATERIAL DATA',
          excelRow: group.excelRow,
          materialGrade: group.materialGrade,
          materialNumber: group.materialNumber,
          description: group.description,
          status,
          validationStatus,
          existingMaterialId: existingMat?.id ?? null,
          existingValues,
          incomingValues,
          changedFields,
          warnings,
          errors,
        });

        const cand = materialCandidatesByExactKey.get(gradeKey) ?? {
          grade: group.materialGrade,
          existingId: existingMat?.id ?? null,
          sizes: new Set<string>(),
          dbSizesMap: existingMat ? (dbSizesByMaterialId.get(existingMat.id) ?? null) : null,
        };
        materialCandidatesByExactKey.set(gradeKey, cand);

        const seenSizesInGroup = new Set<string>();
        for (const sz of group.sizes) {
          const szKey = normalizeKey(sz.normalizedSize);
          cand.sizes.add(szKey);

          const szWarnings: string[] = [];
          const szErrors: string[] = [];
          if (seenSizesInGroup.has(szKey)) {
            szErrors.push(`Duplicate size "${sz.sizeLabel}" under grade "${group.materialGrade}"`);
          }
          seenSizesInGroup.add(szKey);

          const existingSize =
            existingMat ? (dbSizesByMaterialId.get(existingMat.id)?.get(szKey) ?? null) : null;

          const szChangedFields: string[] = [];
          let szStatus: PreviewRecordStatus = 'READY_TO_INSERT';
          let szValidationStatus: PreviewValidationStatus = 'VALID';

          if (szErrors.length > 0) {
            szStatus = 'ERROR';
            szValidationStatus = 'ERROR';
          } else if (existingSize) {
            if (existingSize.sizeLabel !== sz.sizeLabel) {
              szChangedFields.push('sizeLabel');
            }
            if (!existingSize.isActive) {
              szChangedFields.push('isActive');
            }
            if (szChangedFields.length === 0) {
              szStatus = 'UNCHANGED';
            } else {
              szStatus = 'UPDATE_PENDING';
              szValidationStatus = 'WARNING';
              szWarnings.push(`Existing size has changed fields: ${szChangedFields.join(', ')}`);
            }
          }

          previewSizes.push({
            recordKey: `size:${sz.excelRow}`,
            sourceSheet: 'RAW MATERIAL DATA',
            excelRow: sz.excelRow,
            materialGrade: group.materialGrade,
            sizeLabel: sz.sizeLabel,
            normalizedSize: sz.normalizedSize,
            status: szStatus,
            validationStatus: szValidationStatus,
            existingMaterialId: existingMat?.id ?? null,
            existingSizeId: existingSize?.id ?? null,
            existingValues: existingSize
              ? {
                  sizeLabel: existingSize.sizeLabel,
                  normalizedSize: existingSize.normalizedSize,
                  isActive: existingSize.isActive,
                }
              : null,
            incomingValues: {
              sizeLabel: sz.sizeLabel,
              normalizedSize: sz.normalizedSize,
              isActive: true,
            },
            changedFields: szChangedFields,
            warnings: szWarnings,
            errors: szErrors,
          });
        }

        for (const sup of group.suppliers) {
          const matchResult = matchVendorDeterministically(sup.rawSupplierText, dbVendors);
          const supWarnings: string[] = [];
          if (matchResult.warning) supWarnings.push(matchResult.warning);

          const proposedMatchStatus = matchResult.matched ? 'VERIFIED' : 'NEEDS_REVIEW';
          if (!matchResult.matched && !matchResult.ambiguous) {
            supWarnings.push(
              'No unique active Vendor Master match found; will be staged as NEEDS_REVIEW',
            );
          }

          let existingLink = null;
          if (existingMat) {
            existingLink =
              dbSuppliers.find(
                (l) =>
                  l.isActive &&
                  l.rawMaterialId === existingMat.id &&
                  l.rawMaterialSizeId === null &&
                  ((matchResult.matched && l.vendorId === matchResult.matched.id) ||
                    normalizeKey(l.rawSupplierText ?? '') === normalizeKey(sup.rawSupplierText)),
              ) ?? null;
          }

          const supChangedFields: string[] = [];
          let supStatus: PreviewRecordStatus = matchResult.ambiguous
            ? 'REVIEW'
            : 'READY_TO_INSERT';
          let supValidationStatus: PreviewValidationStatus =
            supWarnings.length > 0 ? 'WARNING' : 'VALID';

          if (!matchResult.ambiguous && existingLink) {
            const incomingVendorId = matchResult.matched?.id ?? null;
            if ((existingLink.vendorId ?? null) !== incomingVendorId) {
              supChangedFields.push('vendorId');
            }
            if ((existingLink.rawSupplierText ?? null) !== sup.rawSupplierText) {
              supChangedFields.push('rawSupplierText');
            }
            if (existingLink.matchStatus !== proposedMatchStatus) {
              supChangedFields.push('matchStatus');
            }
            if (supChangedFields.length === 0) {
              supStatus = 'UNCHANGED';
            } else {
              supStatus = 'UPDATE_PENDING';
              supValidationStatus = 'WARNING';
              supWarnings.push(
                `Existing supplier association has changed fields: ${supChangedFields.join(', ')}`,
              );
            }
          }

          previewSuppliers.push({
            recordKey: `sup:${sup.excelRow}`,
            sourceSheet: 'RAW MATERIAL DATA',
            excelRow: sup.excelRow,
            materialGrade: group.materialGrade,
            rawMaterialSizeId: null,
            rawSupplierText: sup.rawSupplierText,
            extractedGstin: matchResult.extractedGstin,
            extractedName: matchResult.extractedName,
            proposedMatchStatus,
            matchedVendor: matchResult.matched
              ? {
                  id: matchResult.matched.id,
                  vendorCode: matchResult.matched.vendorCode,
                  displayName: matchResult.matched.displayName,
                  gstin: matchResult.matched.gstin,
                }
              : null,
            existingSupplierId: existingLink?.id ?? null,
            status: supStatus,
            validationStatus: supValidationStatus,
            existingValues: existingLink
              ? {
                  vendorId: existingLink.vendorId,
                  rawSupplierText: existingLink.rawSupplierText,
                  matchStatus: existingLink.matchStatus,
                }
              : null,
            incomingValues: {
              vendorId: matchResult.matched?.id ?? null,
              rawSupplierText: sup.rawSupplierText,
              matchStatus: proposedMatchStatus,
            },
            changedFields: supChangedFields,
            warnings: supWarnings,
            errors: [],
          });
        }
      }

      const aliasMap = new Map<string, ResolvedMaterialCandidate[]>();
      for (const cand of materialCandidatesByExactKey.values()) {
        const alias = extractShortGradeAlias(cand.grade);
        if (alias) {
          const list = aliasMap.get(alias) ?? [];
          list.push(cand);
          aliasMap.set(alias, list);
        }
      }

      const seenWorkbookParts = new Set<string>();
      for (const part of parsed.parts) {
        const warnings = [...part.warnings];
        const errors = [...part.errors];

        const partKey = normalizeKey(part.partNumber);
        if (partKey && seenWorkbookParts.has(partKey)) {
          errors.push(`Duplicate part number "${part.partNumber}" within workbook`);
        }
        if (partKey) seenWorkbookParts.add(partKey);

        const gradeKey = normalizeKey(part.materialGrade);
        let matchedCand = materialCandidatesByExactKey.get(gradeKey) ?? null;
        let matchType: 'EXACT' | 'ALIAS' | 'UNRESOLVED' | 'AMBIGUOUS' = matchedCand
          ? 'EXACT'
          : 'UNRESOLVED';

        if (!matchedCand && gradeKey) {
          const aliasMatches = aliasMap.get(gradeKey) ?? [];
          if (aliasMatches.length === 1) {
            matchedCand = aliasMatches[0]!;
            matchType = 'ALIAS';
          } else if (aliasMatches.length > 1) {
            matchType = 'AMBIGUOUS';
            warnings.push(
              `Material grade "${part.materialGrade}" matches multiple materials (${aliasMatches.map((a) => a.grade).join(', ')})`,
            );
          } else {
            errors.push(`Material grade "${part.materialGrade}" not found in workbook or database`);
          }
        }

        const sizeKey = normalizeKey(part.rawMaterialSize);
        let matchedSizeId: string | null = null;
        let matchedSizeLabel: string | null = null;
        if (matchedCand) {
          if (!matchedCand.sizes.has(sizeKey)) {
            errors.push(
              `Size "${part.rawMaterialSize}" is not available under material "${matchedCand.grade}"`,
            );
          } else {
            matchedSizeLabel = part.rawMaterialSize;
            matchedSizeId = matchedCand.dbSizesMap?.get(sizeKey)?.id ?? null;
          }
        }

        const existingPart = partKey ? (dbPartByKey.get(partKey) ?? null) : null;
        const changedFields: string[] = [];
        let status: PreviewRecordStatus = 'READY_TO_INSERT';
        let validationStatus: PreviewValidationStatus = warnings.length > 0 ? 'WARNING' : 'VALID';

        if (errors.length > 0) {
          status = 'ERROR';
          validationStatus = 'ERROR';
        } else if (matchType === 'AMBIGUOUS') {
          status = 'REVIEW';
          validationStatus = 'WARNING';
        } else if (existingPart) {
          if (existingPart.partDescription !== part.partDescription) {
            changedFields.push('partDescription');
          }
          if ((existingPart.drawingRevision ?? null) !== part.drawingRevision) {
            changedFields.push('drawingRevision');
          }
          if ((existingPart.drawingRevisionDate ?? null) !== part.drawingRevisionDate) {
            changedFields.push('drawingRevisionDate');
          }
          if ((existingPart.codeNumber ?? null) !== part.codeNumber) {
            changedFields.push('codeNumber');
          }
          if (
            existingPart.weightPerPieceKg === null ||
            !weightsEqual(existingPart.weightPerPieceKg, part.weightPerPieceKg)
          ) {
            changedFields.push('weightPerPieceKg');
          }
          if (
            matchedCand?.existingId &&
            existingPart.rawMaterialId !== matchedCand.existingId
          ) {
            changedFields.push('rawMaterialId');
          }
          if (matchedSizeId && existingPart.rawMaterialSizeId !== matchedSizeId) {
            changedFields.push('rawMaterialSizeId');
          }

          if (changedFields.length === 0) {
            status = 'UNCHANGED';
          } else {
            status = 'UPDATE_PENDING';
            validationStatus = 'WARNING';
            warnings.push(`Existing part has changed fields: ${changedFields.join(', ')}`);
          }
        }

        previewParts.push({
          recordKey: `part:${part.excelRow}`,
          sourceSheet: 'LIST OF PARTS',
          excelRow: part.excelRow,
          serialNumber: part.serialNumber,
          partNumber: part.partNumber,
          drawingRevision: part.drawingRevision,
          drawingRevisionDate: part.drawingRevisionDate,
          codeNumber: part.codeNumber,
          partDescription: part.partDescription,
          materialGradeInput: part.materialGrade,
          rawMaterialSizeInput: part.rawMaterialSize,
          weightPerPieceKg: part.weightPerPieceKg,
          matchedMaterial: {
            id: matchedCand?.existingId ?? null,
            materialGrade: matchedCand?.grade ?? part.materialGrade,
            matchType,
          },
          matchedSize: {
            id: matchedSizeId,
            sizeLabel: matchedSizeLabel,
          },
          existingPartId: existingPart?.id ?? null,
          status,
          validationStatus,
          existingValues: existingPart
            ? {
                partNumber: existingPart.partNumber,
                drawingRevision: existingPart.drawingRevision,
                drawingRevisionDate: existingPart.drawingRevisionDate,
                codeNumber: existingPart.codeNumber,
                partDescription: existingPart.partDescription,
                rawMaterialId: existingPart.rawMaterialId,
                rawMaterialSizeId: existingPart.rawMaterialSizeId,
                weightPerPieceKg: existingPart.weightPerPieceKg,
              }
            : null,
          incomingValues: {
            serialNumber: part.serialNumber,
            partNumber: part.partNumber,
            drawingRevision: part.drawingRevision,
            drawingRevisionDate: part.drawingRevisionDate,
            codeNumber: part.codeNumber,
            partDescription: part.partDescription,
            materialGrade: matchedCand?.grade ?? part.materialGrade,
            rawMaterialSize: part.rawMaterialSize,
            weightPerPieceKg: part.weightPerPieceKg,
          },
          changedFields,
          warnings,
          errors,
        });
      }

      const summary = computePreviewSummary({
        materials: previewMaterials,
        sizes: previewSizes,
        suppliers: previewSuppliers,
        parts: previewParts,
      });

      const fullData: FullImportPreviewData = {
        duplicatePolicy: {
          newValid: 'READY_TO_INSERT',
          identicalExisting: 'UNCHANGED',
          changedExisting: 'UPDATE_PENDING',
          ambiguous: 'REVIEW',
          invalid: 'ERROR',
        },
        summary,
        materials: previewMaterials,
        sizes: previewSizes,
        suppliers: previewSuppliers,
        parts: previewParts,
      };

      const stored = previewStore.save({
        userId: input.userId,
        workbookSha256: input.sha256Checksum,
        originalFilename: input.originalFilename,
        data: fullData,
      });

      const truncated =
        previewMaterials.length > maxPreviewRowsPerSection ||
        previewSizes.length > maxPreviewRowsPerSection ||
        previewSuppliers.length > maxPreviewRowsPerSection ||
        previewParts.length > maxPreviewRowsPerSection;

      return {
        previewToken: stored.token,
        expiresAt: stored.expiresAt,
        originalFilename: stored.originalFilename,
        duplicatePolicy: fullData.duplicatePolicy,
        summary,
        materials: previewMaterials.slice(0, maxPreviewRowsPerSection),
        sizes: previewSizes.slice(0, maxPreviewRowsPerSection),
        suppliers: previewSuppliers.slice(0, maxPreviewRowsPerSection),
        parts: previewParts.slice(0, maxPreviewRowsPerSection),
        truncated,
      };
    },

    getStoredPreviewSlice(input: {
      token: string;
      userId: string;
      section: 'materials' | 'sizes' | 'suppliers' | 'parts';
      page: number;
      limit: number;
    }) {
      const stored = previewStore.getForUser(input.token, input.userId);
      const list = stored.data[input.section];
      const start = (input.page - 1) * input.limit;
      const items = list.slice(start, start + input.limit);
      return {
        previewToken: stored.token,
        expiresAt: stored.expiresAt,
        section: input.section,
        items,
        meta: {
          page: input.page,
          limit: input.limit,
          total: list.length,
          totalPages: Math.max(1, Math.ceil(list.length / input.limit)),
        },
      };
    },

    updatePreviewDecisions(input: {
      token: string;
      userId: string;
      decisions: readonly PreviewDecisionInput[];
    }) {
      const stored = previewStore.getForUser(input.token, input.userId);
      const updated = applyDecisionsToPreviewData(stored.data, input.decisions);
      previewStore.updateForUser?.(input.token, input.userId, updated);
      return {
        previewToken: stored.token,
        expiresAt: stored.expiresAt,
        summary: updated.summary,
      };
    },
  };
}

export const itemMasterImportPreviewService = createItemMasterImportPreviewService();
