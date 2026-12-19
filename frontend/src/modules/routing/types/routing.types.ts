export type RoutingRevisionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SUPERSEDED'
  | 'INACTIVE';

export type RoutingTimeUnit = 'SECONDS' | 'MINUTES' | 'HOURS';
export type RoutingOutputBasis = 'PER_PIECE' | 'PER_CYCLE' | 'PER_BATCH';
export type RoutingDocumentRole =
  | 'WORK_INSTRUCTION'
  | 'DRAWING'
  | 'CONTROL_PLAN'
  | 'SETUP_SHEET'
  | 'OTHER';

export interface RoutingLookupPart {
  id: string;
  partNumber: string;
  partDescription: string;
  itemType: string;
  uom: string;
}

export interface RoutingLookupBom {
  id: string;
  bomNumber: string;
  parentPartId: string;
  activeRevisionId: string | null;
}

export interface RoutingLookupMachineCategory {
  id: string;
  code: string;
  name: string;
}

export interface RoutingLookupMachine {
  id: string;
  machineCode: string;
  machineName: string;
  categoryId: string;
  status: string;
  isActive: boolean;
}

export interface RoutingLookupSkill {
  id: string;
  skillCode: string;
  skillName: string;
  proficiencyScaleId: string;
  isActive: boolean;
}

export interface RoutingLookupProficiencyLevel {
  id: string;
  scaleId: string;
  levelRank: number;
  levelCode: string;
  levelName: string;
}

export interface RoutingLookupQualityGate {
  id: string;
  gateCode: string;
  gateName: string;
  checkpointType: string;
  blocksNextPhase: boolean;
  requiresCocOnPass: boolean;
  isActive: boolean;
}

export interface RoutingLookupInspectionPlan {
  id: string;
  planCode: string;
  title: string;
  checkpointType: string;
  revisionNumber: number;
  isActive: boolean;
}

export interface RoutingLookups {
  parts: RoutingLookupPart[];
  boms: RoutingLookupBom[];
  machineCategories: RoutingLookupMachineCategory[];
  machines: RoutingLookupMachine[];
  skills: RoutingLookupSkill[];
  proficiencyLevels: RoutingLookupProficiencyLevel[];
  qualityGates: RoutingLookupQualityGate[];
  inspectionPlans: RoutingLookupInspectionPlan[];
}

export interface RoutingRevisionRecord {
  id: string;
  organizationId: string;
  routingId: string;
  revisionNumber: number;
  bomRevisionId: string | null;
  bomRevisionNumber?: number | null;
  status: RoutingRevisionStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  notes: string | null;
  changeSummary: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutingListItem {
  id: string;
  organizationId: string;
  routingCode: string;
  routingName: string;
  partId: string;
  bomId: string | null;
  activeRevisionId: string | null;
  description: string | null;
  manufacturingInstructions: string | null;
  isDefaultForPart: boolean;
  isActive: boolean;
  partNumber: string;
  partDescription: string;
  partUom: string;
  partItemType: string;
  bomNumber: string | null;
  latestRevision: RoutingRevisionRecord | null;
  revisionCount: number;
  operationCount: number;
  qcOperationCount: number;
  effectiveStatus: 'CURRENT' | 'FUTURE' | 'EXPIRED' | 'UNSCHEDULED';
  updatedAt: string;
}

export interface RoutingOperationEligibleMachineRecord {
  id: string;
  routingOperationId: string;
  machineId: string;
  isPreferred: boolean;
  notes: string | null;
  machineCode: string;
  machineName: string;
  machineStatus: string;
  machineCategoryId: string;
  machineIsActive: boolean;
}

export interface RoutingOperationSkillRecord {
  id: string;
  routingOperationId: string;
  skillId: string;
  minimumLevelId: string | null;
  isMandatory: boolean;
  notes: string | null;
  skillCode: string;
  skillName: string;
  levelCode: string | null;
  levelName: string | null;
}

export interface RoutingDocumentLinkRecord {
  id: string;
  routingRevisionId: string;
  routingOperationId: string | null;
  documentId: string;
  drawingRevisionId: string | null;
  documentRole: RoutingDocumentRole;
  notes: string | null;
  attachedAt: string;
  originalFilename: string;
  mimeType: string;
  drawingRevisionCode: string | null;
}

export interface RoutingOperationRecord {
  id: string;
  routingRevisionId: string;
  operationSequence: number;
  operationCode: string;
  operationName: string;
  workInstructions: string | null;
  machineCategoryId: string | null;
  machineCategoryCode: string | null;
  machineCategoryName: string | null;
  setupTime: string | null;
  cycleTime: string | null;
  timeUnit: RoutingTimeUnit;
  expectedOutputBasis: RoutingOutputBasis;
  expectedOutputQty: string;
  inputOutputRatio: string;
  dependsOnOperationSequence: number | null;
  isQcRequired: boolean;
  checkpointType: string;
  qualityGateId: string | null;
  qualityGateCode: string | null;
  qualityGateName: string | null;
  inspectionPlanId: string | null;
  inspectionPlanCode: string | null;
  inspectionPlanTitle: string | null;
  operationNotes: string | null;
  isActive: boolean;
  eligibleMachines: RoutingOperationEligibleMachineRecord[];
  requiredSkills: RoutingOperationSkillRecord[];
  documents: RoutingDocumentLinkRecord[];
}

export interface RoutingProductionSnapshotRecord {
  id: string;
  workOrderId: string;
  routingId: string;
  routingRevisionId: string;
  routingCodeSnapshot: string;
  routingNameSnapshot: string;
  revisionNumberSnapshot: number;
  capturedAt: string;
  workOrderNumber: string;
  workOrderStatus: string;
  plannedQty: string;
}

export interface RoutingDetail {
  routing: {
    id: string;
    organizationId: string;
    routingCode: string;
    routingName: string;
    partId: string;
    bomId: string | null;
    activeRevisionId: string | null;
    description: string | null;
    manufacturingInstructions: string | null;
    isDefaultForPart: boolean;
    isActive: boolean;
    partNumber: string;
    partDescription: string;
    partUom: string;
    partItemType: string;
    bomNumber: string | null;
    createdAt: string;
    updatedAt: string;
  };
  revisions: RoutingRevisionRecord[];
  selectedRevision: RoutingRevisionRecord | null;
  operations: RoutingOperationRecord[];
  documents: RoutingDocumentLinkRecord[];
  productionSnapshots: RoutingProductionSnapshotRecord[];
}

export interface RoutingRevisionComparison {
  baseRevision: { id: string; revisionNumber: number; status: RoutingRevisionStatus };
  targetRevision: { id: string; revisionNumber: number; status: RoutingRevisionStatus };
  added: RoutingOperationRecord[];
  removed: RoutingOperationRecord[];
  modified: Array<{ operationCode: string; changes: string[] }>;
}

export interface RoutingOperationPayload {
  operationSequence: number;
  operationCode: string;
  operationName: string;
  workInstructions?: string | null;
  machineCategoryId?: string | null;
  setupTime?: number | null;
  cycleTime?: number | null;
  timeUnit?: RoutingTimeUnit;
  expectedOutputBasis?: RoutingOutputBasis;
  expectedOutputQty?: number;
  inputOutputRatio?: number;
  dependsOnOperationSequence?: number | null;
  isQcRequired?: boolean;
  checkpointType?: string;
  qualityGateId?: string | null;
  inspectionPlanId?: string | null;
  operationNotes?: string | null;
  isActive?: boolean;
  eligibleMachines?: Array<{ machineId: string; isPreferred?: boolean; notes?: string | null }>;
  requiredSkills?: Array<{
    skillId: string;
    minimumLevelId?: string | null;
    isMandatory?: boolean;
    notes?: string | null;
  }>;
}

export interface InstantiateProductionResult {
  workOrder: {
    id: string;
    workOrderNumber: string;
    status: string;
    plannedQty: string;
    authoritativeRoutingId: string | null;
  };
  phases: Array<{
    id: string;
    phaseNumber: number;
    phaseCode: string;
    phaseName: string;
    status: string;
    isQcRequired: boolean;
  }>;
  routingSnapshot: RoutingProductionSnapshotRecord;
}
