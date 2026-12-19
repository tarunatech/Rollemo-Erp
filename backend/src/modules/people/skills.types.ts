import type { EmployeeSummaryRef } from './shiftAssignments.types.js';

export const EMPLOYEE_SKILL_STATUSES = [
  'DRAFT',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'REVOKED',
  'SUPERSEDED',
] as const;
export type EmployeeSkillStatus = (typeof EMPLOYEE_SKILL_STATUSES)[number];

export const EMPLOYEE_SKILL_DOCUMENT_KINDS = [
  'CERTIFICATE',
  'TRAINING_RECORD',
  'ASSESSMENT_EVIDENCE',
  'VERIFICATION_EVIDENCE',
] as const;
export type EmployeeSkillDocumentKind = (typeof EMPLOYEE_SKILL_DOCUMENT_KINDS)[number];

export const SKILL_VERIFICATION_DECISIONS = ['APPROVE', 'REJECT'] as const;
export type SkillVerificationDecision = (typeof SKILL_VERIFICATION_DECISIONS)[number];

export interface SkillCategoryRecord {
  id: string;
  categoryCode: string;
  categoryName: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillProficiencyLevelRecord {
  id: string;
  scaleId: string;
  levelRank: number;
  levelCode: string;
  levelName: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillProficiencyScaleRecord {
  id: string;
  scaleCode: string;
  scaleName: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  levels: SkillProficiencyLevelRecord[];
}

export interface SkillDefinitionRecord {
  id: string;
  categoryId: string;
  proficiencyScaleId: string;
  skillCode: string;
  skillName: string;
  description: string | null;
  requiresVerification: boolean;
  requiresExpiry: boolean;
  defaultValidityDays: number | null;
  requiresEvidence: boolean;
  isActive: boolean;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  category: {
    id: string;
    categoryCode: string;
    categoryName: string;
  };
  proficiencyScale: {
    id: string;
    scaleCode: string;
    scaleName: string;
    levels: SkillProficiencyLevelRecord[];
  };
}

export interface EmployeeSkillDocumentRecord {
  id: string;
  employeeSkillId: string;
  documentId: string;
  documentKind: EmployeeSkillDocumentKind;
  remarks: string | null;
  uploadedBy: string | null;
  createdAt: Date;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  isActive: boolean;
}

export interface EmployeeSkillRecord {
  id: string;
  employeeId: string;
  skillId: string;
  proficiencyLevelId: string;
  assessmentDate: string;
  expiryDate: string | null;
  status: EmployeeSkillStatus;
  effectiveStatus: EmployeeSkillStatus;
  isCurrentlyVerified: boolean;
  isExpired: boolean;
  daysUntilExpiry: number | null;
  competencyNotes: string | null;
  submittedBy: string | null;
  submittedAt: Date | null;
  submissionNotes: string | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  verificationReason: string | null;
  rejectedBy: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  revokedBy: string | null;
  revokedAt: Date | null;
  revocationReason: string | null;
  supersedesRecordId: string | null;
  supersededAt: Date | null;
  supersededBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  employee: EmployeeSummaryRef;
  skill: {
    id: string;
    skillCode: string;
    skillName: string;
    categoryId: string;
    categoryCode: string;
    categoryName: string;
    requiresVerification: boolean;
    requiresExpiry: boolean;
    requiresEvidence: boolean;
    isActive: boolean;
  };
  proficiencyLevel: SkillProficiencyLevelRecord;
  documents: EmployeeSkillDocumentRecord[];
}

export interface SkillMatrixResult {
  referenceDate: string;
  summary: {
    totalEmployeesEvaluated: number;
    totalSkillsEvaluated: number;
    verifiedCount: number;
    pendingVerificationCount: number;
    draftCount: number;
    expiredCount: number;
    expiringWithin30DaysCount: number;
  };
  proficiencyDistribution: Array<{
    levelId: string;
    levelCode: string;
    levelName: string;
    levelRank: number;
    scaleCode: string;
    totalCount: number;
    verifiedCount: number;
  }>;
  departmentBreakdown: Array<{
    department: string;
    employeeCount: number;
    verifiedCount: number;
    pendingCount: number;
    expiredCount: number;
  }>;
  rows: Array<{
    employee: EmployeeSummaryRef;
    skills: Record<
      string,
      {
        recordId: string;
        proficiencyLevelCode: string;
        proficiencyLevelName: string;
        levelRank: number;
        status: EmployeeSkillStatus;
        effectiveStatus: EmployeeSkillStatus;
        isCurrentlyVerified: boolean;
        expiryDate: string | null;
        daysUntilExpiry: number | null;
      } | null
    >;
  }>;
  columns: Array<{
    id: string;
    skillCode: string;
    skillName: string;
    categoryName: string;
    requiresVerification: boolean;
    requiresExpiry: boolean;
  }>;
}

export interface MissingSkillEmployeeEntry {
  employee: EmployeeSummaryRef;
  missingSkills: Array<{
    skillId: string;
    skillCode: string;
    skillName: string;
    categoryName: string;
    currentStatus: EmployeeSkillStatus | 'NOT_RECORDED';
  }>;
}
