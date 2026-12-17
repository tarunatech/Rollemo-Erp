export type PartItemType =
  | 'MANUFACTURED'
  | 'BOUGHT_OUT'
  | 'ASSEMBLY'
  | 'SUBASSEMBLY'
  | 'FINISHED_GOOD';

export type BomRevisionStatus = 'DRAFT' | 'ACTIVE' | 'SUPERSEDED';
export type BomComponentType = 'PART' | 'RAW_MATERIAL_SIZE';
export type BomMakeBuy = 'MAKE' | 'BUY';

export const ALLOWED_BOM_UOMS = ['NOS', 'PCS', 'SET', 'KG', 'G', 'MM', 'MTR'] as const;
export const ALLOWED_RAW_MATERIAL_UOMS = ['KG', 'G', 'MM', 'MTR', 'NOS', 'PCS'] as const;
export const BOM_EXPLOSION_MAX_DEPTH = 20;

export interface BomHeaderRecord {
  id: string;
  bomNumber: string;
  parentPartId: string;
  description: string | null;
  activeRevisionId: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BomRevisionRecord {
  id: string;
  bomId: string;
  revisionNumber: number;
  status: BomRevisionStatus;
  effectiveFrom: string | null;
  notes: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BomLineRecord {
  id: string;
  bomRevisionId: string;
  lineNumber: number;
  componentType: BomComponentType;
  componentPartId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  quantityPerParent: string;
  uom: string;
  scrapPct: string;
  makeBuy: BomMakeBuy;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BomParentPartSummary {
  id: string;
  partNumber: string;
  partDescription: string;
  itemType: PartItemType;
  uom: string;
  drawingRevision: string | null;
  isActive: boolean;
}

export interface BomListItem {
  id: string;
  bomNumber: string;
  description: string | null;
  isActive: boolean;
  parentPart: BomParentPartSummary;
  activeRevision: {
    id: string;
    revisionNumber: number;
    status: BomRevisionStatus;
    effectiveFrom: string | null;
    activatedAt: string | null;
  } | null;
  revisionCount: number;
  latestRevisionStatus: BomRevisionStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface BomRevisionSummary {
  id: string;
  bomId: string;
  revisionNumber: number;
  status: BomRevisionStatus;
  effectiveFrom: string | null;
  notes: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  lineCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BomLineView {
  id: string;
  bomRevisionId: string;
  lineNumber: number;
  componentType: BomComponentType;
  quantityPerParent: string;
  uom: string;
  scrapPct: string;
  makeBuy: BomMakeBuy;
  notes: string | null;
  componentPart: {
    id: string;
    partNumber: string;
    partDescription: string;
    itemType: PartItemType;
    uom: string;
    isActive: boolean;
  } | null;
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

export interface BomDetailView {
  id: string;
  bomNumber: string;
  description: string | null;
  isActive: boolean;
  parentPart: BomParentPartSummary;
  activeRevision: BomRevisionSummary | null;
  revisions: BomRevisionSummary[];
  componentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BomRevisionDetailView extends BomRevisionSummary {
  bomNumber: string;
  parentPartId: string;
  lines: BomLineView[];
}

export interface BomListParams {
  page?: number;
  limit?: number;
  search?: string;
  parentPartId?: string;
  isActive?: 'true' | 'false' | 'all';
  revisionStatus?: BomRevisionStatus;
  sortBy?: 'bomNumber' | 'partNumber' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateBomPayload {
  parentPartId: string;
  description?: string | null;
  notes?: string | null;
  effectiveFrom?: string | null;
}

export interface CreateBomResponse {
  header: BomHeaderRecord;
  initialRevision: BomRevisionRecord;
}

export interface UpdateBomHeaderPayload {
  description: string | null;
}

export interface SetBomActiveStatusPayload {
  isActive: boolean;
}

export interface CreateBomRevisionPayload {
  notes?: string | null;
  effectiveFrom?: string | null;
}

export interface CreateBomLinePayload {
  lineNumber: number;
  componentType: BomComponentType;
  componentPartId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  quantityPerParent: string;
  uom?: string;
  scrapPct?: string;
  makeBuy?: BomMakeBuy;
  notes?: string | null;
}

export interface UpdateBomLinePayload {
  lineNumber?: number;
  componentType?: BomComponentType;
  componentPartId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  quantityPerParent?: string;
  uom?: string;
  scrapPct?: string;
  makeBuy?: BomMakeBuy;
  notes?: string | null;
}

export interface BomTreeNode {
  level: number;
  lineId: string;
  lineNumber: number;
  componentType: BomComponentType;
  componentId: string;
  componentCode: string;
  componentName: string;
  itemType: PartItemType | null;
  makeBuy: BomMakeBuy;
  uom: string;
  quantityPerParent: string;
  scrapPct: string;
  netQuantity: string;
  scrapQuantity: string;
  grossQuantity: string;
  childBomId: string | null;
  childBomNumber: string | null;
  childRevisionId: string | null;
  childRevisionNumber: number | null;
  missingActiveBom: boolean;
  children: BomTreeNode[];
}

export interface BomTreeResponse {
  bomId: string;
  bomNumber: string;
  revisionId: string;
  revisionNumber: number;
  revisionStatus: BomRevisionStatus;
  parentPart: BomParentPartSummary;
  rootQuantity: string;
  maxDepth: number;
  warnings: string[];
  nodes: BomTreeNode[];
}

export interface BomConsolidatedItem {
  componentType: BomComponentType;
  componentId: string;
  componentCode: string;
  componentName: string;
  itemType: PartItemType | null;
  makeBuy: BomMakeBuy;
  uom: string;
  totalNetQuantity: string;
  totalScrapQuantity: string;
  totalGrossQuantity: string;
  sourceBomReferences: Array<{
    bomId: string;
    bomNumber: string;
    revisionNumber: number;
    lineNumber: number;
    level: number;
  }>;
}

export interface BomExplosionResponse {
  bomId: string;
  bomNumber: string;
  revisionId: string;
  revisionNumber: number;
  revisionStatus: BomRevisionStatus;
  parentPart: BomParentPartSummary;
  rootQuantity: string;
  warnings: string[];
  consolidatedItems: BomConsolidatedItem[];
}

export interface WhereUsedEntry {
  level: number;
  bomId: string;
  bomNumber: string;
  bomIsActive: boolean;
  parentPart: BomParentPartSummary;
  revisionId: string;
  revisionNumber: number;
  revisionStatus: BomRevisionStatus;
  lineId: string;
  lineNumber: number;
  quantityPerParent: string;
  uom: string;
  scrapPct: string;
  makeBuy: BomMakeBuy;
}
