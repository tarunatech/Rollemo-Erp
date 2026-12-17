export interface RawMaterialRecord {
  id: string;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RawMaterialListItem extends RawMaterialRecord {
  activeSizeCount: number;
}

export interface RawMaterialSizeSummary {
  id: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RawMaterialSupplierSummary {
  id: string;
  rawMaterialSizeId: string | null;
  vendorId: string | null;
  rawSupplierText: string | null;
  matchStatus: 'VERIFIED' | 'NEEDS_REVIEW';
  isActive: boolean;
  vendor: {
    id: string;
    vendorCode?: string;
    legalName?: string;
    displayName?: string;
    gstin?: string | null;
  } | null;
}

export interface RawMaterialDetails extends RawMaterialRecord {
  sizes: RawMaterialSizeSummary[];
  suppliers: RawMaterialSupplierSummary[];
}

export interface RawMaterialsListParams {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: 'true' | 'false';
  materialGrade?: string;
  materialNumber?: string;
  sortBy?: 'materialGrade' | 'materialNumber' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateRawMaterialPayload {
  materialGrade: string;
  materialNumber?: string | null;
  description?: string | null;
}

export interface UpdateRawMaterialPayload {
  materialGrade?: string;
  materialNumber?: string | null;
  description?: string | null;
  isActive?: boolean;
}

export interface RawMaterialSizeRecord {
  id: string;
  rawMaterialId: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type RawMaterialSizeListItem = RawMaterialSizeRecord;

export interface RawMaterialSizesListParams {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: 'true' | 'false';
  sortBy?: 'sizeLabel' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateRawMaterialSizeItem {
  sizeLabel: string;
}

export interface CreateRawMaterialSizesPayload {
  sizes: CreateRawMaterialSizeItem[];
}

export interface UpdateRawMaterialSizePayload {
  sizeLabel?: string;
  isActive?: boolean;
}

export type SupplierMatchStatus = 'VERIFIED' | 'NEEDS_REVIEW';

export interface RawMaterialSupplierVendorProjection {
  id: string;
  vendorCode: string;
  displayName: string;
  legalName: string;
  gstin: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface RawMaterialSupplierRecord {
  id: string;
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  vendorId: string | null;
  rawSupplierText: string | null;
  matchStatus: SupplierMatchStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RawMaterialSupplierListItem {
  id: string;
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  sizeLabel: string | null;
  matchStatus: SupplierMatchStatus;
  rawSupplierText: string | null;
  isActive: boolean;
  vendor: RawMaterialSupplierVendorProjection | null;
  createdAt: string;
  updatedAt: string;
}

export interface RawMaterialSuppliersListParams {
  page?: number;
  limit?: number;
  search?: string;
  matchStatus?: SupplierMatchStatus;
  isActive?: 'true' | 'false' | 'all';
  sortBy?: 'createdAt' | 'matchStatus';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateRawMaterialSupplierPayload {
  vendorId?: string | null;
  sizeId?: null;
  rawSupplierText?: string | null;
  matchStatus: SupplierMatchStatus;
}

export interface UpdateRawMaterialSupplierPayload {
  vendorId?: string | null;
  sizeId?: null;
  rawSupplierText?: string | null;
  matchStatus?: SupplierMatchStatus;
  isActive?: boolean;
}

export interface PartRecord {
  id: string;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  weightPerPieceKg: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PartWithMaterialSummary {
  id: string;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  itemType?: 'MANUFACTURED' | 'BOUGHT_OUT' | 'ASSEMBLY' | 'SUBASSEMBLY' | 'FINISHED_GOOD';
  uom?: string;
  weightPerPieceKg: string | null;
  isActive: boolean;
  rawMaterial: {
    id: string;
    materialGrade: string;
    materialNumber: string | null;
    isActive: boolean;
  } | null;
  rawMaterialSize: {
    id: string;
    sizeLabel: string;
    isActive: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface PartsListParams {
  page?: number;
  limit?: number;
  search?: string;
  partNumber?: string;
  drawingRevision?: string;
  rawMaterialId?: string;
  rawMaterialSizeId?: string;
  isActive?: 'true' | 'false' | 'all';
  sortBy?: 'partNumber' | 'partDescription' | 'drawingRevisionDate' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
}

export interface CreatePartPayload {
  serialNumber?: string | null;
  partNumber: string;
  drawingRevision?: string | null;
  drawingRevisionDate?: string | null;
  codeNumber?: string | null;
  partDescription: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  weightPerPieceKg: string;
}

export interface UpdatePartPayload {
  serialNumber?: string | null;
  partNumber?: string;
  drawingRevision?: string | null;
  drawingRevisionDate?: string | null;
  codeNumber?: string | null;
  partDescription?: string;
  rawMaterialId?: string;
  rawMaterialSizeId?: string;
  weightPerPieceKg?: string;
  isActive?: boolean;
}

export type PreviewRecordStatus =
  | 'READY_TO_INSERT'
  | 'UNCHANGED'
  | 'UPDATE_PENDING'
  | 'UPDATE_APPROVED'
  | 'KEEP_EXISTING'
  | 'REVIEW'
  | 'ERROR';

export type PreviewValidationStatus = 'VALID' | 'WARNING' | 'ERROR';

export type ImportPreviewSection = 'materials' | 'sizes' | 'suppliers' | 'parts';

export type PreviewDecisionValue = 'UPDATE' | 'KEEP_EXISTING';

export interface PreviewDecisionInput {
  recordKey: string;
  decision: PreviewDecisionValue;
}

export interface PreviewBaseItem {
  recordKey: string;
  sourceSheet: 'RAW MATERIAL DATA' | 'LIST OF PARTS';
  excelRow: number;
  status: PreviewRecordStatus;
  validationStatus: PreviewValidationStatus;
  existingValues: Record<string, unknown> | null;
  incomingValues: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
  errors: string[];
}

export interface PreviewMaterialItem extends PreviewBaseItem {
  sourceSheet: 'RAW MATERIAL DATA';
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  existingMaterialId: string | null;
}

export interface PreviewSizeItem extends PreviewBaseItem {
  sourceSheet: 'RAW MATERIAL DATA';
  materialGrade: string;
  sizeLabel: string;
  normalizedSize: string;
  existingMaterialId: string | null;
  existingSizeId: string | null;
}

export interface PreviewSupplierItem extends PreviewBaseItem {
  sourceSheet: 'RAW MATERIAL DATA';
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
}

export interface PreviewPartItem extends PreviewBaseItem {
  sourceSheet: 'LIST OF PARTS';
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
}

export type AnyPreviewItem =
  | PreviewMaterialItem
  | PreviewSizeItem
  | PreviewSupplierItem
  | PreviewPartItem;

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

export interface ImportPreviewResponse {
  previewToken: string;
  expiresAt: string;
  originalFilename: string;
  summary: ImportPreviewSummary;
  materials: PreviewMaterialItem[];
  sizes: PreviewSizeItem[];
  suppliers: PreviewSupplierItem[];
  parts: PreviewPartItem[];
  truncated: boolean;
}

export interface ImportPreviewSliceParams {
  section: ImportPreviewSection;
  page?: number;
  limit?: number;
}

export interface UpdatePreviewDecisionsResponse {
  previewToken: string;
  expiresAt: string;
  summary: ImportPreviewSummary;
}

export interface ImportFailedRecord {
  recordKey: string;
  sourceSheet: string;
  excelRow: number;
  reason: string;
}

export interface ImportReconciliationReport {
  previewToken: string;
  originalFilename: string;
  totalProcessed: number;
  inserted: number;
  updated: number;
  skipped: number;
  keptExisting: number;
  reviewRequired: number;
  failedCount: number;
  failedRecords: ImportFailedRecord[];
}
